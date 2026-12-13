import { setOpKeyword } from "@text-to-sql/shared";
import type { DialectId, SemanticIR } from "@text-to-sql/shared";

export interface SemanticValidationResult {
  passed: boolean;
  issues: string[];
}

const AGG_FNS = ["SUM", "AVG", "MIN", "MAX", "COUNT"] as const;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sqlContains(sql: string, needle: string): boolean {
  return new RegExp(`\\b${escapeRe(needle)}\\b`, "i").test(sql);
}

function relationReferenced(sql: string, table: string): boolean {
  const t = escapeRe(table);
  return new RegExp(`(?:\\bFROM\\s+|\\bJOIN\\s+|,\\s*)${t}\\b(?!\\s*\\.)`, "i").test(sql);
}

function columnReferenced(
  sql: string,
  col: string,
  tables: readonly ValidatorTable[] | undefined
): boolean {
  if (sqlContains(sql, col)) return true;
  if (!tables || !col.includes(".")) return false;
  const tail = col.split(".").pop()!;
  const owners = tables.filter((t) =>
    t.columns.some((c) => c.name.toLowerCase() === tail.toLowerCase())
  );
  if (owners.length !== 1) return false;
  return sqlContains(sql, tail);
}

const RANKING_WINDOW_FNS = new Set(["ROW_NUMBER", "RANK", "DENSE_RANK"]);

function windowFnAccepted(planFn: string, sql: string): boolean {
  if (RANKING_WINDOW_FNS.has(planFn.toUpperCase())) {
    return /\b(?:ROW_NUMBER|RANK|DENSE_RANK)\s*\(/i.test(sql) && /\bOVER\s*\(/i.test(sql);
  }
  return new RegExp(`\\b${planFn}\\s*\\(`, "i").test(sql) && /\bOVER\s*\(/i.test(sql);
}

function extractLimit(sql: string, dialect: DialectId): number | null {
  const patterns: RegExp[] =
    dialect === "mssql"
      ? [/TOP\s+(\d+)/i, /FETCH\s+NEXT\s+(\d+)\s+ROWS?/i]
      : dialect === "oracle"
        ? [/FETCH\s+(?:NEXT|FIRST)\s+(\d+)\s+ROWS?/i]
        : [/LIMIT\s+(\d+)/i];
  for (const re of patterns) {
    const m = sql.match(re);
    if (m) return Number(m[1]);
  }
  return null;
}

function extractOffset(sql: string): number | null {
  const m = sql.match(/OFFSET\s+(\d+)/i);
  return m ? Number(m[1]) : null;
}

function extractOrderByClause(sql: string): string | null {
  const m = sql.match(/ORDER\s+BY\s+([\s\S]*?)(?:\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|$)/i);
  return m ? m[1]! : null;
}

function countSelects(sql: string): number {
  return (sql.match(/\bSELECT\b/gi) ?? []).length;
}

interface ValidatorTable {
  name: string;
  columns: Array<{ name: string; type: string }>;
  foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
}

const Q_GROUP_CUE_RE =
  /\b(?:for\s+each|each|every|per)\s+[a-z_]+|group(?:ed|ing)?\s+by|within\s+each|by\s+[a-z_]+\s*$/i;
const Q_MEASURE_RE =
  /\b(?:total|sum|count|number of|average|avg|mean|spent|spend|spending|revenue|min|max)\b/i;
const Q_SUM_RE =
  /\b(?:total|sum)\s+(?:amount|spent|spend|spending|sales|revenue|value|price|cost|quantity)\b|\btotal\s+(?:sales|revenue|spend|amount|value)\b|\bsum\s*\(/i;
const Q_COUNT_RE = /\bnumber of\b|\bcount of\b|\bhow many\b|\bcount\s*\(/i;
const Q_AVG_RE = /\baverage\b|\bavg\b|\bmean\b/i;

function singularWord(w: string): string {
  const s = w.toLowerCase();
  return s.endsWith("s") && !s.endsWith("ss") ? s.slice(0, -1) : s;
}

function questionTableMentions(
  question: string,
  tables: readonly ValidatorTable[]
): ValidatorTable[] {
  const q = question.toLowerCase();
  return tables.filter((t) => {
    const name = t.name.toLowerCase();
    const sing = singularWord(name);
    const spaced = name.replace(/_/g, " ");
    const singSpaced = sing.replace(/_/g, " ");
    const candidates = new Set([name, sing, spaced, singSpaced].filter((c) => c.length >= 3));
    for (const c of candidates) {
      if (new RegExp(`\\b${escapeRe(c)}s?\\b`).test(q)) return true;
    }
    return false;
  });
}

function tablesFkLinked(a: ValidatorTable, b: ValidatorTable): boolean {
  const bn = b.name.toLowerCase();
  const an = a.name.toLowerCase();
  return (
    a.foreignKeys.some((f) => f.referencesTable.toLowerCase() === bn) ||
    b.foreignKeys.some((f) => f.referencesTable.toLowerCase() === an)
  );
}

function validateQuestionConsistency(
  plan: SemanticIR,
  sql: string,
  question: string,
  tables: readonly ValidatorTable[] | undefined
): string[] {
  const issues: string[] = [];
  const q = question.toLowerCase();

  for (const w of plan.windows ?? []) {
    for (const p of w.partitionBy ?? []) {
      const tail = p.split(".").pop() ?? p;
      if (!/\bPARTITION\s+BY\b/i.test(sql) || !sqlContains(sql, tail)) {
        issues.push(`Window function is missing required PARTITION BY column '${tail}'.`);
      }
    }
  }

  const handlesGroupingInternally =
    (plan.analyticalCols?.length ?? 0) > 0 || (plan.ctes?.length ?? 0) > 0;
  const hasSetLevelAgg =
    !!plan.aggFn ||
    (plan.extraAggs?.length ?? 0) > 0 ||
    (plan.having?.length ?? 0) > 0 ||
    /\b(?:sum|count|avg|average|min|max)\s*\(/i.test(q);
  const impliesGrouping = Q_GROUP_CUE_RE.test(q) && Q_MEASURE_RE.test(q) && hasSetLevelAgg;
  if (
    impliesGrouping &&
    !handlesGroupingInternally &&
    plan.groupBy.length === 0 &&
    !/\bGROUP\s+BY\b/i.test(sql) &&
    !/\$group\b/i.test(sql)
  ) {
    issues.push("Question implies grouped aggregation but query has no GROUP BY clause.");
  }

  const requiredAggs: Array<{ fn: string; cue: RegExp }> = [
    { fn: "SUM", cue: Q_SUM_RE },
    { fn: "COUNT", cue: Q_COUNT_RE },
    { fn: "AVG", cue: Q_AVG_RE }
  ];
  for (const { fn, cue } of requiredAggs) {
    if (!cue.test(q)) continue;
    if (new RegExp(`\\b${fn}\\s*\\(`, "i").test(sql)) continue;
    issues.push(`Question requires a ${fn} aggregate but the query does not use ${fn}().`);
  }

  if (tables && tables.length >= 2 && !/\bJOIN\b/i.test(sql) && !(plan.joins?.length ?? 0)) {
    const mentioned = questionTableMentions(question, tables);
    if (mentioned.length >= 2) {
      const linked = mentioned.some((a, i) =>
        mentioned.slice(i + 1).some((b) => tablesFkLinked(a, b))
      );
      if (linked && (impliesGrouping || Q_MEASURE_RE.test(q))) {
        issues.push(
          `Question references multiple related tables (${mentioned
            .map((t) => `'${t.name}'`)
            .join(", ")}) but the query has no JOIN.`
        );
      }
    }
  }

  if (tables && tables.length > 0) {
    const tableNames = new Set(tables.map((t) => t.name.toLowerCase()));
    const qualifiedRe = /\b([a-zA-Z_][\w$]*)\.([a-zA-Z_][\w$]*)/g;
    const flagged = new Set<string>();
    for (const m of sql.matchAll(qualifiedRe)) {
      if (m.index !== undefined && sql[m.index - 1] === ".") continue;
      const qualifier = m[1]!.toLowerCase();
      if (!tableNames.has(qualifier) || flagged.has(qualifier)) continue;
      const relRe = new RegExp(
        `\\b(?:from|join|update|into)\\s+(?:[a-zA-Z_][\\w$]*\\.)?${escapeRe(qualifier)}\\b` +
          `|\\bwith\\s+${escapeRe(qualifier)}\\s+as\\b` +
          `|\\bas\\s+${escapeRe(qualifier)}\\b`,
        "i"
      );
      if (!relRe.test(sql)) {
        flagged.add(qualifier);
        issues.push(`Query references table '${qualifier}' which does not appear in FROM/JOIN.`);
      }
    }
  }

  return issues;
}

function validateSqlPlan(
  plan: SemanticIR,
  sql: string,
  dialect: DialectId,
  question?: string,
  tables?: readonly ValidatorTable[]
): string[] {
  const issues: string[] = [];
  sql = sql.replace(/["'`]/g, "");

  for (const j of plan.joins ?? []) {
    const joinRe = new RegExp(
      `\\b(?:INNER\\s+|LEFT\\s+|RIGHT\\s+|FULL\\s+)?JOIN\\s+${escapeRe(j.table)}\\b`,
      "i"
    );
    if (!joinRe.test(sql) && !relationReferenced(sql, j.table)) {
      issues.push(`Missing required JOIN on table '${j.table}'.`);
    }
  }

  if (plan.groupBy.length > 0 || plan.dateTrunc) {
    if (!/\bGROUP\s+BY\b/i.test(sql)) {
      issues.push("Missing required GROUP BY clause.");
    } else {
      const groupClause = sql.match(
        /GROUP\s+BY\s+([\s\S]*?)(?:\s+HAVING\b|\s+ORDER\s+BY\b|\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|$)/i
      );
      const groupText = groupClause?.[1] ?? "";
      const requiredCols = [...plan.groupBy];
      if (plan.dateTrunc) requiredCols.push(plan.dateTrunc.column);
      for (const col of requiredCols) {
        const ok =
          col === "category"
            ? /\bCASE\b/i.test(groupText) || columnReferenced(groupText, col, tables)
            : columnReferenced(groupText, col, tables);
        if (!ok) {
          issues.push(`GROUP BY is missing required column '${col}'.`);
        }
      }
    }
  }

  if (plan.having && plan.having.length > 0 && !/\bHAVING\b/i.test(sql)) {
    issues.push("Missing required HAVING clause.");
  }

  if (plan.orderBy && plan.orderBy.length > 0) {
    const orderClause = extractOrderByClause(sql);
    if (!orderClause) {
      issues.push("Missing required ORDER BY clause.");
    } else {
      const segments = orderClause.split(",").map((s) => s.replace(/["'`]/g, ""));
      for (const o of plan.orderBy) {
        const want = o.direction === "desc" ? "DESC" : "ASC";
        const candidates = [escapeRe(o.expr), escapeRe(o.expr.split(".").pop() ?? o.expr)];
        let seg: string | undefined;
        let got: string | undefined;
        for (const cand of candidates) {
          const dirRe = new RegExp(`\\b${cand}\\s+(ASC|DESC)\\b`, "i");
          seg = segments.find((s) => dirRe.test(s));
          if (seg) {
            got = seg.match(dirRe)![1]!.toUpperCase();
            break;
          }
        }
        if (!seg && /^(sum|avg|min|max|count)_/i.test(o.expr) && plan.metric) {
          const fn = o.expr.split("_")[0]!.toUpperCase();
          const metricTail = escapeRe(plan.metric.split(".").pop() ?? plan.metric);
          const aggRe = new RegExp(`\\b${fn}\\s*\\([^)]*\\b${metricTail}\\b`, "i");
          seg = segments.find((s) => aggRe.test(s));
          if (seg) got = seg.match(/\b(ASC|DESC)\b/i)?.[1]?.toUpperCase();
        }
        if (!seg) {
          seg = segments.find((s) => sqlContains(s, o.expr));
          if (!seg) {
            issues.push(`ORDER BY is missing required expression '${o.expr}'.`);
            continue;
          }
          const other = o.direction === "desc" ? "ASC" : "DESC";
          if (new RegExp(`\\b${other}\\b`, "i").test(seg)) {
            issues.push(`ORDER BY direction for '${o.expr}' should be ${want}.`);
          }
          continue;
        }
        if (got !== want) {
          issues.push(`ORDER BY direction for '${o.expr}' should be ${want}.`);
        }
      }
    }
  } else if (
    (plan.intent === "top_n" || plan.intent === "bottom_n" || plan.sortDirection) &&
    plan.metric &&
    !/\bORDER\s+BY\b/i.test(sql)
  ) {
    issues.push("Missing required ORDER BY clause for sorted results.");
  }

  if (plan.limit !== null) {
    const found = extractLimit(sql, dialect);
    if (found === null) {
      issues.push(`Missing required LIMIT ${plan.limit}.`);
    } else if (found !== plan.limit) {
      issues.push(`Expected LIMIT ${plan.limit} but found LIMIT ${found}.`);
    }
  }

  if (plan.offset !== null && plan.offset !== undefined) {
    const found = extractOffset(sql);
    if (found === null) {
      issues.push(`Missing required OFFSET ${plan.offset}.`);
    } else if (found !== plan.offset) {
      issues.push(`Expected OFFSET ${plan.offset} but found OFFSET ${found}.`);
    }
  }

  if ((plan.intent === "distinct" || plan.distinct === true) && !/\bDISTINCT\b/i.test(sql)) {
    issues.push("Missing required DISTINCT.");
  }

  for (const w of plan.windows ?? []) {
    if (!windowFnAccepted(w.fn, sql)) {
      issues.push(`Missing required window function ${w.fn}() OVER (...).`);
    }
  }

  for (const cte of plan.ctes ?? []) {
    if (!/\bWITH\b/i.test(sql)) {
      issues.push(`Missing required WITH clause for CTE '${cte.name}'.`);
      continue;
    }
    if (!new RegExp(`\\b${escapeRe(cte.name)}\\b`, "i").test(sql)) {
      issues.push(`Missing required CTE '${cte.name}'.`);
    }
    for (const w of cte.windows ?? []) {
      if (!windowFnAccepted(w.fn, sql)) {
        issues.push(`Missing required window function ${w.fn}() OVER (...) in CTE '${cte.name}'.`);
      }
    }
    for (const ow of cte.outerWhere ?? []) {
      if (!columnReferenced(sql, ow.column, tables)) {
        issues.push(`Missing outer filter on '${ow.column}' for CTE '${cte.name}'.`);
      }
    }
  }

  for (const a of plan.analyticalCols ?? []) {
    const aliasRe = new RegExp(`\\bAS\\s+["'\x60]?${escapeRe(a.alias)}\\b`, "i");
    if (!aliasRe.test(sql)) {
      issues.push(`Missing required analytical expression aliased '${a.alias}'.`);
    }
  }

  for (const op of plan.setOps ?? []) {
    const keyword = setOpKeyword(op, dialect);
    if (!new RegExp(`\\b${keyword}\\b`, "i").test(sql)) {
      issues.push(`Missing required set operation ${op}.`);
    }
  }

  for (const sq of plan.subqueries ?? []) {
    if (sq.kind === "exists" && !/\bEXISTS\s*\(/i.test(sql)) {
      issues.push("Missing required EXISTS subquery.");
    } else if (sq.kind === "scalar" && countSelects(sql) < 2) {
      issues.push("Missing required scalar subquery.");
    } else if (sq.kind === "in" && !/\bIN\s*\(\s*SELECT/i.test(sql)) {
      issues.push("Missing required IN subquery.");
    }
  }

  if (plan.caseExprs && plan.caseExprs.length > 0 && !/\bCASE\b[\s\S]*\bEND\b/i.test(sql)) {
    issues.push("Missing required CASE expression.");
  }

  const aggChecks: Array<{ fn: string; label: string }> = [];
  if (plan.aggFn && AGG_FNS.includes(plan.aggFn)) {
    aggChecks.push({ fn: plan.aggFn, label: `${plan.aggFn} aggregate` });
  }
  if (plan.intent === "count") aggChecks.push({ fn: "COUNT", label: "COUNT aggregate" });
  if (plan.intent === "avg_min_max" && !plan.aggFn) {
    aggChecks.push({ fn: "AVG", label: "AVG aggregate" });
  }
  for (const check of aggChecks) {
    const re = new RegExp(`\\b${check.fn}\\s*\\(`, "i");
    if (!re.test(sql)) {
      issues.push(`Missing required ${check.label}.`);
    }
  }
  if (plan.metric && (plan.intent === "avg_min_max" || plan.intent === "group")) {
    const fn = plan.aggFn ?? (plan.intent === "avg_min_max" ? "AVG" : "SUM");
    const metricTail = escapeRe(plan.metric.split(".").pop() ?? plan.metric);
    const metricRe = new RegExp(`\\b${fn}\\s*\\(\\s*(?:"?\\w+"?\\.)?"?${metricTail}"?\\s*\\)`, "i");
    if (!metricRe.test(sql)) {
      issues.push(`Aggregate does not reference required metric '${plan.metric}'.`);
    }
  }

  if (plan.dateRange && !columnReferenced(sql, plan.dateRange.column, tables)) {
    issues.push(`Missing date filter on column '${plan.dateRange.column}'.`);
  }

  for (const f of plan.filters) {
    if (f.op === "RAW" || f.column === "_exists") continue;
    if (!columnReferenced(sql, f.column, tables)) {
      issues.push(`Missing filter on column '${f.column}'.`);
    }
  }

  if (question) {
    issues.push(...validateQuestionConsistency(plan, sql, question, tables));
  }

  return issues;
}

function validateMongoPlan(plan: SemanticIR, spec: unknown): string[] {
  const issues: string[] = [];
  let parsed: {
    pipeline?: Array<Record<string, unknown>>;
    operation?: string;
    limit?: number;
    skip?: number;
  } | null = null;
  try {
    parsed = typeof spec === "string" ? JSON.parse(spec) : (spec as typeof parsed);
  } catch {
    return ["Generated MongoDB spec is not valid JSON."];
  }
  if (!parsed || typeof parsed !== "object") return ["Generated MongoDB spec is empty."];

  const stages = parsed.pipeline ?? [];
  const stageKeys = stages.map((s) => Object.keys(s)[0] ?? "");

  if (plan.groupBy.length > 0 && !stageKeys.includes("$group")) {
    issues.push("Missing required $group stage for grouping dimensions.");
  }
  if ((plan.having?.length ?? 0) > 0) {
    const groupIdx = stageKeys.indexOf("$group");
    const matchAfter = stageKeys.findIndex((k, i) => k === "$match" && i > groupIdx);
    if (groupIdx === -1 || matchAfter === -1) {
      issues.push("Missing required post-grouping $match for HAVING condition.");
    }
  }
  for (const j of plan.joins ?? []) {
    const hasLookup = stages.some(
      (s) =>
        typeof s.$lookup === "object" &&
        s.$lookup !== null &&
        (s.$lookup as { from?: string }).from === j.table
    );
    if (!hasLookup) issues.push(`Missing required $lookup for collection '${j.table}'.`);
  }
  if (plan.limit !== null) {
    const limitStage = stages.find((s) => typeof s.$limit === "number");
    const found =
      (limitStage ? (limitStage.$limit as number) : null) ??
      (parsed.operation === "find" ? (parsed.limit ?? null) : null);
    if (found === null) issues.push(`Missing required limit ${plan.limit}.`);
    else if (found !== plan.limit) issues.push(`Expected limit ${plan.limit} but found ${found}.`);
  }
  if (plan.offset !== null && plan.offset !== undefined) {
    const skipStage = stages.some((s) => s.$skip === plan.offset);
    const findSkip = parsed.operation === "find" && parsed.skip === plan.offset;
    if (!skipStage && !findSkip) issues.push(`Missing required skip/offset ${plan.offset}.`);
  }
  if ((plan.intent === "distinct" || plan.distinct === true) && parsed.operation !== "aggregate") {
    issues.push("DISTINCT queries require an aggregation pipeline.");
  }
  for (const f of plan.filters) {
    if (f.op === "RAW" || f.column === "_exists") continue;
    const inMatch = stages.some(
      (s) => s.$match && typeof s.$match === "object" && f.column in (s.$match as object)
    );
    const inFindFilter =
      parsed.operation === "find" &&
      typeof (parsed as { filter?: object }).filter === "object" &&
      f.column in ((parsed as { filter?: object }).filter ?? {});
    if (!inMatch && !inFindFilter) {
      issues.push(`Missing filter on field '${f.column}'.`);
    }
  }
  return issues;
}

export function validateSemanticCoverage(
  plan: SemanticIR | null,
  query: string | null,
  dialect: DialectId,
  queryLanguage: "sql" | "mongodb_pipeline",
  question?: string,
  schemaTables?: readonly ValidatorTable[]
): SemanticValidationResult {
  if (!plan || !query) return { passed: true, issues: [] };
  const issues =
    queryLanguage === "mongodb_pipeline"
      ? validateMongoPlan(plan, query)
      : validateSqlPlan(plan, query, dialect, question, schemaTables);
  return { passed: issues.length === 0, issues };
}
