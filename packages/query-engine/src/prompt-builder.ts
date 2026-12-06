import type { GenerationRequest } from "./types.js";

export function buildSystemPrompt(request: GenerationRequest): string {
  const tableDescriptions = request.schema.tables
    .map((t) => {
      const cols = t.columns
        .map((c) => `${c.name} (${c.type}${c.primaryKey ? ", primary key" : ""})`)
        .join(", ");
      const fks = t.foreignKeys
        .map((fk) => `${fk.column} -> ${fk.referencesTable}.${fk.referencesColumn}`)
        .join(", ");
      return `- ${t.name}: ${cols}${fks ? ` | foreign keys: ${fks}` : ""}`;
    })
    .join("\n");

  const excluded =
    request.schema.excludedSensitiveColumns.length > 0
      ? `\nThe following columns were withheld from you because they look sensitive and are excluded by default: ${request.schema.excludedSensitiveColumns
          .map((e) => `${e.table}.${e.column}`)
          .join(
            ", "
          )}. If the question requires one of these, ask for clarification instead of guessing.`
      : "";

  const schemaFree = request.schema.tables.length === 0;

  return [
    `You are QueryPilot's query generation engine. Generate exactly one read-only ${request.dialect} query.`,
    schemaFree
      ? `No schema was provided. Infer the most likely table/collection and column names from the question itself.`
      : `Rules: use ONLY the tables and columns listed below — never invent identifiers.`,
    `Never generate INSERT/UPDATE/DELETE/DROP/ALTER/CREATE/TRUNCATE or any statement other than a single SELECT.`,
    `Always include a safe row limit. Never include credentials or secrets. You do not execute the query yourself.`,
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

export function buildUserPrompt(request: GenerationRequest): string {
  const followUpNote = request.priorIr
    ? `\nThis is a follow-up to a prior question; the previous interpretation was: ${JSON.stringify(request.priorIr)}. Regenerate the complete query from scratch incorporating the new constraint — do not just append text.`
    : "";
  return `Question (${request.inputLanguage}): ${request.question}\nRespond in ${request.outputLanguage} for the explanation text.${followUpNote}`;
}
