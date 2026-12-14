import type { SemanticIR } from "@text-to-sql/shared";

import type { GenerationRequest } from "./types.js";

function promptSafeIdent(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 128 ? `${cleaned.slice(0, 128)}…` : cleaned;
}

export function buildSystemPrompt(request: GenerationRequest): string {
  const tableDescriptions = request.schema.tables
    .map((t) => {
      const cols = t.columns
        .map(
          (c) =>
            `${promptSafeIdent(c.name)} (${promptSafeIdent(c.type)}${c.primaryKey ? ", primary key" : ""})`
        )
        .join(", ");
      const fks = t.foreignKeys
        .map(
          (fk) =>
            `${promptSafeIdent(fk.column)} -> ${promptSafeIdent(fk.referencesTable)}.${promptSafeIdent(fk.referencesColumn)}`
        )
        .join(", ");
      return `- ${promptSafeIdent(t.name)}: ${cols}${fks ? ` | foreign keys: ${fks}` : ""}`;
    })
    .join("\n");

  const excluded =
    request.schema.excludedSensitiveColumns.length > 0
      ? `\nThe following columns were withheld from you because they look sensitive and are excluded by default: ${request.schema.excludedSensitiveColumns
          .map((e) => `${promptSafeIdent(e.table)}.${promptSafeIdent(e.column)}`)
          .join(
            ", "
          )}. If the question requires one of these, ask for clarification instead of guessing.`
      : "";

  const schemaFree = request.schema.tables.length === 0;

  return [
    `You are Text-To-SQL's query generation engine. Generate exactly one read-only ${request.dialect} query.`,
    schemaFree
      ? `No schema was provided. Infer the most likely table/collection and column names from the question itself.`
      : `Rules: use ONLY the tables and columns listed below — never invent identifiers.`,
    `Never generate INSERT/UPDATE/DELETE/DROP/ALTER/CREATE/TRUNCATE or any statement other than a single SELECT.`,
    `Always include a safe row limit. Never include credentials or secrets. You do not execute the query yourself.`,
    request.dialect === "mssql"
      ? `SQL Server note: prefix string literals containing non-ASCII characters with N (for example N'李明') — plain '...' literals are interpreted in the database code page and non-ASCII text is lost.`
      : ``,
    schemaFree
      ? `If the request is too ambiguous to infer a reasonable table or column, ask a clarification question instead of guessing. List every identifier you inferred in the assumptions array.`
      : `If the request is ambiguous or cannot be answered with the given schema, ask a clarification question instead of guessing.`,
    ``,
    schemaFree
      ? `Schema: none provided — infer identifiers from the question.`
      : `Schema (dialect: ${request.dialect}):`,
    tableDescriptions,
    excluded,
    ``,
    `Respond ONLY with a single JSON object matching the structured response contract.`
  ].join("\n");
}

function summarizePlan(ir: SemanticIR): string {
  const parts: string[] = [];
  if (ir.intent && ir.intent !== "unknown") parts.push(`intent=${ir.intent}`);
  if (ir.entity) parts.push(`entity=${promptSafeIdent(ir.entity)}`);
  if (ir.metric) parts.push(`metric=${promptSafeIdent(ir.metric)}`);
  if (ir.filters.length > 0)
    parts.push(
      `filters=${ir.filters
        .map(
          (f) => `${promptSafeIdent(f.column)}${f.op}${f.value}${f.inferred ? " (inferred)" : ""}`
        )
        .join(",")}`
    );
  if (ir.groupBy.length > 0) parts.push(`groupBy=${ir.groupBy.map(promptSafeIdent).join(",")}`);
  if (ir.having?.length)
    parts.push(
      `having=${ir.having.map((h) => `${promptSafeIdent(h.column)}${h.op}${h.value}`).join(",")}`
    );
  if (ir.joins?.length)
    parts.push(
      `joins=${ir.joins.map((j) => `${j.kind} ${promptSafeIdent(j.table)} ON ${promptSafeIdent(j.on)}`).join("; ")}`
    );
  if (ir.orderBy?.length)
    parts.push(
      `orderBy=${ir.orderBy.map((o) => `${promptSafeIdent(o.expr)} ${o.direction}`).join(",")}`
    );
  else if (ir.sortDirection) parts.push(`sort=${ir.sortDirection}`);
  if (ir.limit !== null && ir.limit !== undefined) parts.push(`limit=${ir.limit}`);
  if (ir.offset !== null && ir.offset !== undefined) parts.push(`offset=${ir.offset}`);
  if (ir.distinct || ir.intent === "distinct") parts.push("distinct=true");
  if (ir.windows?.length)
    parts.push(
      `windows=${ir.windows
        .map(
          (w) =>
            `${w.fn}(${w.column ? promptSafeIdent(w.column) : "*"})` +
            (w.partitionBy?.length
              ? ` PARTITION BY ${w.partitionBy.map(promptSafeIdent).join(",")}`
              : "") +
            (w.orderBy ? ` ORDER BY ${promptSafeIdent(w.orderBy)}` : "")
        )
        .join(",")}`
    );
  if (ir.extraAggs?.length)
    parts.push(
      `extraAggs=${ir.extraAggs
        .map(
          (e) =>
            `${e.fn}(${e.column ? promptSafeIdent(e.column) : "*"}) AS ${promptSafeIdent(e.alias)}`
        )
        .join(",")}`
    );
  if (ir.setOps?.length) parts.push(`setOps=${ir.setOps.join(",")}`);
  if (ir.subqueries?.length)
    parts.push(
      `subqueries=${ir.subqueries.map((s) => `${s.kind}:${promptSafeIdent(s.table)}`).join(",")}`
    );
  if (ir.caseExprs?.length) parts.push(`caseExprs=${ir.caseExprs.length}`);
  if (ir.dateRange) parts.push(`dateRange=${promptSafeIdent(ir.dateRange.column)}`);
  if (ir.aggFn) parts.push(`aggFn=${ir.aggFn}`);
  if (ir.complexity) parts.push(`complexity=${ir.complexity}`);
  return parts.join("; ");
}

export function buildUserPrompt(request: GenerationRequest): string {
  const followUpNote = request.priorIr
    ? `\nThis is a follow-up to a prior question; the previous interpretation was: ${JSON.stringify(request.priorIr)}. Regenerate the complete query from scratch incorporating the new constraint — do not just append text.`
    : "";
  const planNote = request.planHint
    ? `\nPreliminary semantic parse of the question (a hint, NOT authoritative): ${summarizePlan(request.planHint)}.\nThe user's question is the source of truth — preserve its exact conditions, numeric values, operators and sorting intent. Elements marked (inferred) are unverified guesses: confirm them against the question and schema, and never reproduce a filter or value that the question does not support.`
    : "";
  const correctionNote =
    request.correctionContext && request.correctionContext.length > 0
      ? `\nA previous attempt failed semantic validation. Fix exactly these problems and preserve everything else: ${request.correctionContext.join("; ")}.`
      : "";
  return `Question (${request.inputLanguage}): ${request.question}\nRespond in ${request.outputLanguage} for the explanation text.${followUpNote}${planNote}${correctionNote}`;
}
