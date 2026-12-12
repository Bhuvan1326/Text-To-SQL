import { isSensitiveColumnName } from "@text-to-sql/security";
import type { DialectId, GeneratedQueryResult, SchemaTable } from "@text-to-sql/shared";

import type { LLMProvider } from "../src/llm-provider.js";
import { MockLLMProvider } from "../src/mock-llm-provider.js";
import { generateQuery } from "../src/query-generator.js";

import type { EvalCase, EvalDifficulty, EvalExpectations } from "./dataset.js";
import { EVAL_DATASET } from "./dataset.js";
import { EVAL_SCHEMAS } from "./schemas.js";

export interface EvalCheckResult {
  dimension: string;
  passed: boolean;
  detail: string;
}

export interface EvalCaseResult {
  caseId: string;
  difficulty: EvalDifficulty;
  mode: string;
  dialect: string;
  passed: boolean;
  status: string;
  query: string | null;
  checks: EvalCheckResult[];
}

export interface EvalReport {
  totalCases: number;
  passedCases: number;
  caseAccuracy: number;
  byDimension: Record<string, { passed: number; total: number; accuracy: number }>;
  byDifficulty: Record<EvalDifficulty, { passed: number; total: number; accuracy: number }>;
  byMode: Record<string, { passed: number; total: number; accuracy: number }>;
  results: EvalCaseResult[];
}

const DIFFICULTIES: EvalDifficulty[] = ["easy", "medium", "hard", "expert"];

function extractSqlLimit(sql: string, dialect: DialectId): number | null {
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

function extractSqlOffset(sql: string): number | null {
  const m = sql.match(/OFFSET\s+(\d+)/i);
  return m ? Number(m[1]) : null;
}

function extractOrderClause(sql: string): string {
  const m = sql.match(/ORDER\s+BY\s+([\s\S]*?)(?:\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|$)/i);
  return m?.[1] ?? "";
}

function extractGroupClause(sql: string): string {
  const m = sql.match(
    /GROUP\s+BY\s+([\s\S]*?)(?:\s+HAVING\b|\s+ORDER\s+BY\b|\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|$)/i
  );
  return m?.[1] ?? "";
}

interface MongoShape {
  operation?: string;
  pipeline?: Array<Record<string, unknown>>;
  filter?: Record<string, unknown>;
  sort?: Record<string, unknown>;
  limit?: number;
  skip?: number;
  projection?: Record<string, unknown>;
}

function parseMongo(query: string | null): MongoShape | null {
  if (!query) return null;
  try {
    return JSON.parse(query) as MongoShape;
  } catch {
    return null;
  }
}

function mongoStages(spec: MongoShape | null): string[] {
  if (!spec) return [];
  if (spec.pipeline) {
    return spec.pipeline.map((s) => Object.keys(s)[0] ?? "");
  }
  const stages: string[] = [];
  if (spec.filter && Object.keys(spec.filter).length > 0) stages.push("$match");
  if (spec.sort) stages.push("$sort");
  if (spec.skip !== undefined) stages.push("$skip");
  if (spec.limit !== undefined) stages.push("$limit");
  if (spec.projection) stages.push("$project");
  return stages;
}

function mongoLimit(spec: MongoShape | null): number | null {
  if (!spec) return null;
  if (spec.pipeline) {
    const stage = spec.pipeline.find((s) => typeof s.$limit === "number");
    return stage ? (stage.$limit as number) : null;
  }
  return spec.limit ?? null;
}

function mongoSkip(spec: MongoShape | null): number | null {
  if (!spec) return null;
  if (spec.pipeline) {
    const stage = spec.pipeline.find((s) => typeof s.$skip === "number");
    return stage ? (stage.$skip as number) : null;
  }
  return spec.skip ?? null;
}

function countJoinKeywords(sql: string): number {
  return (sql.match(/\bJOIN\b/gi) ?? []).length;
}

function countSelects(sql: string): number {
  return (sql.match(/\bSELECT\b/gi) ?? []).length;
}

function check(dimension: string, passed: boolean, detail: string): EvalCheckResult {
  return { dimension, passed, detail };
}

function evalExpectations(
  evalCase: EvalCase,
  result: GeneratedQueryResult,
  ir: unknown
): EvalCheckResult[] {
  const exp: EvalExpectations = evalCase.expect;
  const checks: EvalCheckResult[] = [];
  const sql = result.query ?? "";
  const isMongo = result.queryLanguage === "mongodb_pipeline";
  const mongo = isMongo ? parseMongo(result.query) : null;
  const syntaxDim = evalCase.id.startsWith("dialect") ? "dialect" : "syntax";

  if (exp.status) {
    checks.push(
      check(
        "intent",
        result.status === exp.status &&
          (exp.status !== "needs_clarification" || Boolean(result.clarificationQuestion)),
        `status=${result.status} expected=${exp.status}`
      )
    );
  }

  if (exp.queryContains) {
    for (const re of exp.queryContains) {
      checks.push(check(syntaxDim, re.test(sql), `expected ${re} in query`));
    }
  }
  if (exp.queryNotContains) {
    for (const re of exp.queryNotContains) {
      checks.push(check(syntaxDim, !re.test(sql), `unexpected ${re} in query`));
    }
  }

  if (exp.joinCount !== undefined) {
    const actual = isMongo
      ? mongoStages(mongo).filter((s) => s === "$lookup").length
      : countJoinKeywords(sql);
    checks.push(
      check("join", actual >= exp.joinCount, `joins=${actual} expected>=${exp.joinCount}`)
    );
  }

  if (exp.groupByCols && exp.groupByCols.length > 0) {
    if (isMongo) {
      const groupText = JSON.stringify(mongo?.pipeline?.find((s) => "$group" in s) ?? {});
      for (const col of exp.groupByCols) {
        checks.push(
          check(
            "group_having",
            groupText.includes(`$${col}`) || groupText.includes(col),
            `groupBy col '${col}'`
          )
        );
      }
    } else {
      const groupText = extractGroupClause(sql);
      for (const col of exp.groupByCols) {
        const re = new RegExp(`\\b${col.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
        checks.push(check("group_having", re.test(groupText), `GROUP BY missing '${col}'`));
      }
    }
  }

  if (exp.having !== undefined) {
    const hasHaving = isMongo
      ? mongoStages(mongo).includes("$match") &&
        mongoStages(mongo).indexOf("$match") > mongoStages(mongo).indexOf("$group")
      : /\bHAVING\b/i.test(sql);
    checks.push(check("group_having", hasHaving === exp.having, "having clause"));
  }

  if (exp.orderBy && exp.orderBy.length > 0 && !isMongo) {
    const orderText = extractOrderClause(sql);
    for (const o of exp.orderBy) {
      const colRe = new RegExp(`\\b${o.expr}\\b`, "i");
      checks.push(check("sort_pagination", colRe.test(orderText), `ORDER BY '${o.expr}'`));
      if (o.dir) {
        const dirRe = new RegExp(`\\b${o.dir}\\b`, "i");
        checks.push(check("sort_pagination", dirRe.test(orderText), `direction ${o.dir}`));
      }
    }
  }

  if (exp.limit !== undefined) {
    const actual = isMongo ? mongoLimit(mongo) : extractSqlLimit(sql, evalCase.dialect ?? "sqlite");
    checks.push(
      check("sort_pagination", actual === exp.limit, `limit=${actual} expected=${exp.limit}`)
    );
  }

  if (exp.offset !== undefined) {
    const actual = isMongo ? mongoSkip(mongo) : extractSqlOffset(sql);
    checks.push(
      check("sort_pagination", actual === exp.offset, `offset=${actual} expected=${exp.offset}`)
    );
  }

  if (exp.distinct !== undefined && !isMongo) {
    checks.push(check("projection", /\bDISTINCT\b/i.test(sql) === exp.distinct, "DISTINCT"));
  }

  if (exp.windowFn) {
    const fnRe = new RegExp(`\\b${exp.windowFn}\\s*\\(`, "i");
    checks.push(
      check("window", fnRe.test(sql) && /\bOVER\s*\(/i.test(sql), `window ${exp.windowFn}() OVER`)
    );
  }

  if (exp.setOp) {
    checks.push(
      check("set_ops", new RegExp(`\\b${exp.setOp}\\b`, "i").test(sql), `set op ${exp.setOp}`)
    );
  }

  if (exp.subquery) {
    let ok = false;
    if (exp.subquery === "exists") ok = /\bEXISTS\s*\(/i.test(sql);
    else if (exp.subquery === "scalar") ok = countSelects(sql) >= 2;
    else if (exp.subquery === "in") ok = /\bIN\s*\(\s*SELECT/i.test(sql);
    checks.push(check("subquery_cte", ok, `subquery ${exp.subquery}`));
  }

  if (exp.caseExpr !== undefined) {
    checks.push(
      check("conditional", /\bCASE\b[\s\S]*\bEND\b/i.test(sql) === exp.caseExpr, "CASE expr")
    );
  }

  if (exp.aggregateFn) {
    checks.push(
      check(
        "aggregation",
        new RegExp(`\\b${exp.aggregateFn}\\s*\\(`, "i").test(sql),
        `aggregate ${exp.aggregateFn}()`
      )
    );
  }

  if (exp.mongoStages && exp.mongoStages.length > 0) {
    const stages = mongoStages(mongo);
    for (const s of exp.mongoStages) {
      checks.push(check("mongo_structure", stages.includes(s), `mongo stage ${s}`));
    }
  }

  if (exp.tablesUsed) {
    const actual = result.tablesUsed.map((t) => t.toLowerCase());
    for (const t of exp.tablesUsed) {
      checks.push(check("entity", actual.includes(t.toLowerCase()), `tablesUsed missing '${t}'`));
    }
  }

  if (exp.columnsUsed) {
    const actual = result.columnsUsed.map((c) => c.toLowerCase());
    for (const c of exp.columnsUsed) {
      checks.push(check("column", actual.includes(c.toLowerCase()), `columnsUsed missing '${c}'`));
    }
  }

  if (exp.complexity) {
    checks.push(
      check("complexity", result.complexity === exp.complexity, `complexity=${result.complexity}`)
    );
  }

  if (exp.semanticValidationPassed !== undefined) {
    checks.push(
      check(
        "semantic",
        result.semanticValidation?.passed === exp.semanticValidationPassed,
        `semanticValidation.passed=${result.semanticValidation?.passed}`
      )
    );
  }

  if (exp.executionEligible !== undefined) {
    checks.push(
      check(
        "eligibility",
        result.executionEligible === exp.executionEligible,
        `eligible=${result.executionEligible}`
      )
    );
  }

  if (exp.inferredIdentifiersMarked) {
    checks.push(
      check(
        "metadata",
        result.schemaContext === "none" && (result.inferredIdentifiers?.length ?? 0) > 0,
        "inferred identifiers marked"
      )
    );
  }

  if (result.status === "success" && exp.status !== "needs_clarification") {
    checks.push(
      check(
        "explanation",
        Boolean(result.explanation && result.explanation.length > 0),
        "explanation present"
      )
    );
    checks.push(
      check(
        "metadata",
        result.complexity !== undefined &&
          Array.isArray(result.tablesUsed) &&
          Array.isArray(result.columnsUsed) &&
          result.semanticValidation !== undefined,
        "metadata fields populated"
      )
    );
    checks.push(
      check(
        "semantic",
        result.semanticValidation?.passed === true,
        `semantic issues: ${(result.semanticValidation?.issues ?? []).join("; ") || "none"}`
      )
    );
  }

  void ir;
  return checks;
}

function approveAllSensitive(schema: readonly SchemaTable[]): Set<string> {
  const approved = new Set<string>();
  for (const t of schema) {
    for (const c of t.columns) {
      if (c.sensitive || isSensitiveColumnName(c.name)) approved.add(`${t.name}.${c.name}`);
    }
  }
  return approved;
}

export async function runEvalCase(
  evalCase: EvalCase,
  provider: LLMProvider = new MockLLMProvider()
): Promise<EvalCaseResult> {
  const schema =
    evalCase.mode === "schema_free"
      ? []
      : evalCase.schema
        ? (EVAL_SCHEMAS[evalCase.schema] ?? [])
        : [];
  const dialect: DialectId = evalCase.dialect ?? (evalCase.mongo ? "mongodb" : "sqlite");

  const outcome = await generateQuery({
    question: evalCase.question,
    inputLanguage: "en",
    outputLanguage: "en",
    dialect,
    schema,
    provider,
    approvedSensitiveColumns: approveAllSensitive(schema)
  });

  const checks = evalExpectations(evalCase, outcome.result, outcome.ir);
  return {
    caseId: evalCase.id,
    difficulty: evalCase.difficulty,
    mode: evalCase.mode + (evalCase.mongo ? "+mongo" : ""),
    dialect,
    passed: checks.every((c) => c.passed),
    status: outcome.result.status,
    query: outcome.result.query,
    checks
  };
}

export async function runEval(
  dataset: EvalCase[] = EVAL_DATASET,
  provider?: LLMProvider
): Promise<EvalReport> {
  const results: EvalCaseResult[] = [];
  for (const evalCase of dataset) {
    results.push(await runEvalCase(evalCase, provider));
  }

  const dimStats = new Map<string, { passed: number; total: number }>();
  const diffStats = new Map<EvalDifficulty, { passed: number; total: number }>();
  const modeStats = new Map<string, { passed: number; total: number }>();
  for (const d of DIFFICULTIES) diffStats.set(d, { passed: 0, total: 0 });

  for (const r of results) {
    diffStats.get(r.difficulty)!.total += 1;
    if (r.passed) diffStats.get(r.difficulty)!.passed += 1;
    const m = modeStats.get(r.mode) ?? { passed: 0, total: 0 };
    m.total += 1;
    if (r.passed) m.passed += 1;
    modeStats.set(r.mode, m);

    for (const c of r.checks) {
      const s = dimStats.get(c.dimension) ?? { passed: 0, total: 0 };
      s.total += 1;
      if (c.passed) s.passed += 1;
      dimStats.set(c.dimension, s);
    }
  }

  const passedCases = results.filter((r) => r.passed).length;
  const toRecord = <K extends string>(
    stats: Map<K, { passed: number; total: number }>
  ): Record<K, { passed: number; total: number; accuracy: number }> => {
    const out = {} as Record<K, { passed: number; total: number; accuracy: number }>;
    for (const [k, v] of stats) {
      out[k] = { ...v, accuracy: v.total === 0 ? 1 : v.passed / v.total };
    }
    return out;
  };

  return {
    totalCases: results.length,
    passedCases,
    caseAccuracy: results.length === 0 ? 1 : passedCases / results.length,
    byDimension: toRecord(dimStats),
    byDifficulty: toRecord(diffStats) as EvalReport["byDifficulty"],
    byMode: toRecord(modeStats),
    results
  };
}

export function formatEvalReport(report: EvalReport): string {
  const lines: string[] = [];
  lines.push(
    `Eval: ${report.passedCases}/${report.totalCases} cases passed (${(report.caseAccuracy * 100).toFixed(1)}%)`
  );
  lines.push("\nBy difficulty:");
  for (const d of DIFFICULTIES) {
    const s = report.byDifficulty[d];
    lines.push(`  ${d.padEnd(8)} ${s.passed}/${s.total} (${(s.accuracy * 100).toFixed(0)}%)`);
  }
  lines.push("\nBy mode:");
  for (const [m, s] of Object.entries(report.byMode)) {
    lines.push(`  ${m.padEnd(16)} ${s.passed}/${s.total} (${(s.accuracy * 100).toFixed(0)}%)`);
  }
  lines.push("\nBy dimension:");
  for (const [d, s] of Object.entries(report.byDimension).sort()) {
    lines.push(`  ${d.padEnd(18)} ${s.passed}/${s.total} (${(s.accuracy * 100).toFixed(0)}%)`);
  }
  const failures = report.results.filter((r) => !r.passed);
  if (failures.length > 0) {
    lines.push(`\nFailures (${failures.length}):`);
    for (const f of failures) {
      const bad = f.checks.filter((c) => !c.passed);
      lines.push(`  ${f.caseId}: ${bad.map((c) => `${c.dimension}(${c.detail})`).join("; ")}`);
    }
  }
  return lines.join("\n");
}
