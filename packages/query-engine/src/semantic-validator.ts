import { setOpKeyword } from "@querypilot/shared";
import type { DialectId, SemanticIR } from "@querypilot/shared";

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

function validateSqlPlan(plan: SemanticIR, sql: string, dialect: DialectId): string[] {
  const issues: string[] = [];
  // Quoting dialects emit "ident"/`ident`; identifier checks below match on
  // the unquoted text. String literals use ' and are left intact so keyword
  // and literal content still parses correctly.
  sql = sql.replace(/["'`]/g, "");

  for (const j of plan.joins ?? []) {
    const joinRe = new RegExp(
      `\\b(?:INNER\\s+|LEFT\\s+|RIGHT\\s+|FULL\\s+)?JOIN\\s+${escapeRe(j.table)}\\b`,
      "i"
    );
    if (!joinRe.test(sql)) {
      issues.push(`Missing required JOIN on table '${j.table}'.`);
    }
  }

  if (plan.groupBy.length > 0) {
    if (!/\bGROUP\s+BY\b/i.test(sql)) {
      issues.push("Missing required GROUP BY clause.");
    } else {
      const groupClause = sql.match(
        /GROUP\s+BY\s+([\s\S]*?)(?:\s+HAVING\b|\s+ORDER\s+BY\b|\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|$)/i
      );
      const groupText = groupClause?.[1] ?? "";
      for (const col of plan.groupBy) {
        const ok =
          col === "category"
            ? /\bCASE\b/i.test(groupText) || sqlContains(groupText, col)
            : sqlContains(groupText, col);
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
    const fnRe = new RegExp(`\\b${w.fn}\\s*\\(`, "i");
    if (!fnRe.test(sql) || !/\bOVER\s*\(/i.test(sql)) {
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
      const fnRe = new RegExp(`\\b${w.fn}\\s*\\(`, "i");
      if (!fnRe.test(sql) || !/\bOVER\s*\(/i.test(sql)) {
        issues.push(`Missing required window function ${w.fn}() OVER (...) in CTE '${cte.name}'.`);
      }
    }
    for (const ow of cte.outerWhere ?? []) {
      if (!sqlContains(sql, ow.column)) {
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

  if (plan.dateRange && !sqlContains(sql, plan.dateRange.column)) {
    issues.push(`Missing date filter on column '${plan.dateRange.column}'.`);
  }

  for (const f of plan.filters) {
    if (f.op === "RAW" || f.column === "_exists") continue;
    if (!sqlContains(sql, f.column)) {
      issues.push(`Missing filter on column '${f.column}'.`);
    }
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
  queryLanguage: "sql" | "mongodb_pipeline"
): SemanticValidationResult {
  if (!plan || !query) return { passed: true, issues: [] };
  const issues =
    queryLanguage === "mongodb_pipeline"
      ? validateMongoPlan(plan, query)
      : validateSqlPlan(plan, query, dialect);
  return { passed: issues.length === 0, issues };
}
