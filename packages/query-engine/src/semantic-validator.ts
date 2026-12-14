import { setOpKeyword } from "@text-to-sql/shared";
import type { DialectId, SemanticIR } from "@text-to-sql/shared";

import {
  extractQuestionConditions,
  type ConditionTable,
  type QuestionCondition
} from "./semantic-conditions.js";
import { SORT_RANK_WORDS } from "./semantic-lexicon.js";
import { parseSqlNumericLiteral } from "./semantic-numerics.js";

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

interface NormalizedPredicate {
  column: string;
  op: string;
  num?: number;
  lo?: number;
  hi?: number;
  str?: string;
}

const NUM_PRED_RE =
  /\b([A-Za-z_][\w$]*(?:\.[A-Za-z_][\w$]*)?)\s*(>=|<=|<>|!=|=|>|<)\s*(-?\d[\d,]*(?:\.\d+)?)/g;
const AGG_PRED_RE =
  /\b[A-Za-z_][\w$]*\s*\(\s*([A-Za-z_][\w$.]*)\s*\)\s*(>=|<=|<>|!=|=|>|<)\s*(-?\d[\d,]*(?:\.\d+)?)/g;
const BETWEEN_PRED_RE =
  /\b([A-Za-z_][\w$]*(?:\.[A-Za-z_][\w$]*)?)\s+BETWEEN\s+(-?\d[\d,]*(?:\.\d+)?)\s+AND\s+(-?\d[\d,]*(?:\.\d+)?)/gi;
const STR_EQ_RE = /\b([A-Za-z_][\w$]*(?:\.[A-Za-z_][\w$]*)?)\s*(=|!=|<>)\s*'((?:[^']|'')*)'/g;

function colTail(col: string): string {
  return col.split(".").pop()!.toLowerCase();
}

function extractSqlPredicates(rawSql: string): NormalizedPredicate[] {
  const stripped = rawSql.replace(/["'`]/g, "");
  const strScan = rawSql.replace(/["`]/g, "");
  const preds: NormalizedPredicate[] = [];
  const pushNum = (col: string, op: string, rawNum: string) => {
    const n = parseSqlNumericLiteral(rawNum);
    if (n !== null) preds.push({ column: colTail(col), op, num: n });
  };
  for (const m of stripped.matchAll(NUM_PRED_RE)) pushNum(m[1]!, m[2]!, m[3]!);
  for (const m of stripped.matchAll(AGG_PRED_RE)) pushNum(m[1]!, m[2]!, m[3]!);
  for (const m of stripped.matchAll(BETWEEN_PRED_RE)) {
    const lo = parseSqlNumericLiteral(m[2]!);
    const hi = parseSqlNumericLiteral(m[3]!);
    if (lo !== null && hi !== null) {
      preds.push({ column: colTail(m[1]!), op: "BETWEEN", lo, hi });
    }
  }
  for (const m of strScan.matchAll(STR_EQ_RE)) {
    preds.push({ column: colTail(m[1]!), op: m[2]!, str: m[3]!.replace(/''/g, "'") });
  }
  return preds;
}

const MONGO_OP_TO_PRED: Record<string, string> = {
  $gt: ">",
  $gte: ">=",
  $lt: "<",
  $lte: "<=",
  $eq: "=",
  $ne: "!="
};

function extractMongoPredicates(spec: unknown): NormalizedPredicate[] {
  const preds: NormalizedPredicate[] = [];
  const visitMatch = (match: unknown) => {
    if (!match || typeof match !== "object" || Array.isArray(match)) return;
    for (const [field, cond] of Object.entries(match as Record<string, unknown>)) {
      if (field.startsWith("$")) continue;
      const column = colTail(field);
      if (cond !== null && typeof cond === "object" && !Array.isArray(cond)) {
        let matched = false;
        for (const [opKey, opVal] of Object.entries(cond as Record<string, unknown>)) {
          const op = MONGO_OP_TO_PRED[opKey];
          if (!op) continue;
          matched = true;
          if (typeof opVal === "number") {
            preds.push({ column, op, num: opVal });
          } else if (typeof opVal === "string") {
            preds.push({ column, op, str: opVal });
          }
        }
        if (!matched) {
          // Equality match on a sub-document/regex etc. — skip.
        }
      } else if (typeof cond === "number") {
        preds.push({ column, op: "=", num: cond });
      } else if (typeof cond === "string") {
        preds.push({ column, op: "=", str: cond });
      } else if (cond === null) {
        preds.push({ column, op: "=", str: "null" });
      }
    }
  };

  const root = spec as {
    pipeline?: Array<Record<string, unknown>>;
    filter?: unknown;
    operation?: string;
  } | null;
  if (!root || typeof root !== "object") return preds;
  for (const stage of root.pipeline ?? []) {
    if (stage.$match !== undefined) visitMatch(stage.$match);
    // Post-grouping $match on aggregated fields still counts as a predicate.
  }
  if (root.filter !== undefined) visitMatch(root.filter);
  return preds;
}

function numericEq(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

const EXPECTED_OPS: Record<string, string[]> = {
  ">": [">"],
  ">=": [">="],
  "<": ["<"],
  "<=": ["<="],
  "=": ["="],
  BETWEEN: ["BETWEEN"]
};

/**
 * Check that every question-derived numeric condition appears in the
 * generated predicates with the same operator and normalized value.
 * In schema-free mode column names are inferred, so matching is on
 * operator+value; with a schema the column must match too.
 */
function matchExpectedConditions(
  expected: QuestionCondition[],
  preds: NormalizedPredicate[],
  schemaFree: boolean
): string[] {
  const issues: string[] = [];
  const wantCol = (cond: QuestionCondition) => colTail(cond.column);

  for (const cond of expected) {
    const ops = EXPECTED_OPS[cond.op] ?? [cond.op];
    let found = false;
    if (cond.op === "BETWEEN" && cond.rangeLo !== undefined && cond.rangeHi !== undefined) {
      found = preds.some(
        (p) =>
          p.op === "BETWEEN" &&
          numericEq(p.lo ?? NaN, cond.rangeLo!) &&
          numericEq(p.hi ?? NaN, cond.rangeHi!) &&
          (schemaFree || p.column === wantCol(cond))
      );
      if (!found) {
        const col = wantCol(cond);
        found =
          preds.some(
            (p) =>
              (schemaFree || p.column === col) &&
              p.op === ">=" &&
              p.num !== undefined &&
              numericEq(p.num, cond.rangeLo!)
          ) &&
          preds.some(
            (p) =>
              (schemaFree || p.column === col) &&
              p.op === "<=" &&
              p.num !== undefined &&
              numericEq(p.num, cond.rangeHi!)
          );
      }
    } else if (cond.numValue !== undefined) {
      found = preds.some(
        (p) =>
          ops.includes(p.op) &&
          p.num !== undefined &&
          numericEq(p.num, cond.numValue!) &&
          (schemaFree || p.column === wantCol(cond))
      );
    }
    if (!found) {
      const desc =
        cond.op === "BETWEEN"
          ? `${cond.column} BETWEEN ${cond.rangeLo} AND ${cond.rangeHi}`
          : `${cond.column} ${cond.op} ${cond.numValue}`;
      issues.push(
        `Question condition '${desc}' is missing or has a different operator/value in the query.`
      );
    }
  }
  return issues;
}

function findUngroundedStringFilters(preds: NormalizedPredicate[], question: string): string[] {
  const issues: string[] = [];
  const q = question.toLowerCase();
  for (const p of preds) {
    if (p.str === undefined) continue;
    const v = p.str.toLowerCase();
    if (v === "" || v === "null") continue;
    if (SORT_RANK_WORDS.has(v)) {
      issues.push(
        `Filter on '${p.column}' uses sorting/ranking word '${p.str}' as a value — sorting intent must not become a filter.`
      );
      continue;
    }
    const grounded = new RegExp(`\\b${escapeRe(v)}\\b`, "i").test(q);
    if (!grounded) {
      issues.push(
        `Unexpected filter on '${p.column}' with value '${p.str}' — the value does not appear in the question.`
      );
    }
  }
  return issues;
}

function matchPlanNumericFilters(
  plan: SemanticIR,
  preds: NormalizedPredicate[],
  schemaFree: boolean
): string[] {
  const issues: string[] = [];
  for (const f of plan.filters) {
    if (f.op === "RAW" || f.column === "_exists") continue;
    const col = colTail(f.column);
    if ([">", ">=", "<", "<=", "="].includes(f.op)) {
      const n = parseSqlNumericLiteral(f.value);
      if (n === null) continue; // string equality handled by ungrounded check
      const ops = EXPECTED_OPS[f.op] ?? [f.op];
      const found = preds.some(
        (p) =>
          ops.includes(p.op) &&
          p.num !== undefined &&
          numericEq(p.num, n) &&
          (schemaFree || p.column === col)
      );
      if (!found) {
        issues.push(
          `Plan filter '${f.column} ${f.op} ${f.value}' is missing or has a different value in the query.`
        );
      }
    } else if (f.op === "BETWEEN") {
      const parts = f.value.split(/\s+AND\s+/i);
      const lo = parts[0] ? parseSqlNumericLiteral(parts[0]) : null;
      const hi = parts[1] ? parseSqlNumericLiteral(parts[1]) : null;
      if (lo === null || hi === null) continue;
      const found = preds.some(
        (p) =>
          p.op === "BETWEEN" &&
          numericEq(p.lo ?? NaN, lo) &&
          numericEq(p.hi ?? NaN, hi) &&
          (schemaFree || p.column === col)
      );
      if (!found) {
        issues.push(
          `Plan filter '${f.column} BETWEEN ${f.value}' is missing or has different bounds in the query.`
        );
      }
    } else if (f.op === "=" && f.value.startsWith("'")) {
      const inner = f.value.slice(1, -1).replace(/''/g, "'");
      const found = preds.some(
        (p) =>
          (p.op === "=" || p.op === "!=") &&
          p.str !== undefined &&
          p.str === inner &&
          (schemaFree || p.column === col)
      );
      if (!found) {
        issues.push(
          `Plan filter '${f.column} = ${f.value}' is missing or has a different value in the query.`
        );
      }
    }
  }
  return issues;
}

function validateLiteralFidelity(
  plan: SemanticIR,
  question: string,
  tables: readonly ValidatorTable[] | undefined,
  preds: NormalizedPredicate[]
): string[] {
  const schemaFree = !tables || tables.length === 0;
  const condTables = (tables ?? []) as unknown as ConditionTable[];
  const entityTable = plan.entity
    ? (condTables.find((t) => t.name.toLowerCase() === plan.entity!.toLowerCase()) ?? null)
    : null;
  const { conditions } = extractQuestionConditions(question, condTables, {
    impliedColumn: plan.metric ?? null,
    entityTable
  });

  const issues = [
    ...matchExpectedConditions(conditions, preds, schemaFree),
    ...matchPlanNumericFilters(plan, preds, schemaFree),
    ...findUngroundedStringFilters(preds, question)
  ];
  return [...new Set(issues)];
}

function validateSqlPlan(
  plan: SemanticIR,
  sql: string,
  dialect: DialectId,
  question?: string,
  tables?: readonly ValidatorTable[]
): string[] {
  const issues: string[] = [];
  const rawSql = sql;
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
    issues.push(...validateLiteralFidelity(plan, question, tables, extractSqlPredicates(rawSql)));
  }

  return issues;
}

function validateMongoPlan(
  plan: SemanticIR,
  spec: unknown,
  question?: string,
  tables?: readonly ValidatorTable[]
): string[] {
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

  if (question) {
    issues.push(...validateLiteralFidelity(plan, question, tables, extractMongoPredicates(parsed)));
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
      ? validateMongoPlan(plan, query, question, schemaTables)
      : validateSqlPlan(plan, query, dialect, question, schemaTables);
  return { passed: issues.length === 0, issues };
}
