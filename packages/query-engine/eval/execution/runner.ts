import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getRemoteAdapter, SqliteAdapter } from "@querypilot/database-adapters";
import type {
  ExecuteReadOnlyOptions,
  ExecuteReadOnlyResult,
  RemoteConnection,
  RemoteDialectId
} from "@querypilot/database-adapters";
import { isSensitiveColumnName } from "@querypilot/security";
import type { DialectId, GeneratedQueryResult } from "@querypilot/shared";

import type { LLMProvider } from "../../src/llm-provider.js";
import { MockLLMProvider } from "../../src/mock-llm-provider.js";
import { generateQuery } from "../../src/query-generator.js";
import { EVAL_SCHEMAS } from "../schemas.js";

import { compareResults, type ExpectedResult } from "./compare.js";
import { EXEC_CASES, type ExecCase, type ExpectedResultsFile } from "./exec-cases.js";
import {
  defaultExecConfigs,
  probeDialect,
  seedDialect,
  type ExecDialectConfig
} from "./seed-dialects.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXPECTED = JSON.parse(
  readFileSync(path.join(__dirname, "expected-results.json"), "utf8")
) as ExpectedResultsFile;

const EXEC_OPTS: ExecuteReadOnlyOptions = {
  timeoutMs: 15000,
  maxRows: 5000,
  maxResultBytes: 4 * 1024 * 1024
};

export interface ExecCheck {
  dimension: "generation" | "execution" | "comparison" | "security";
  passed: boolean;
  detail: string;
}

export type SchemaMode = "provided" | "free";
export type FailureCategory =
  | "generation_error"
  | "status_mismatch"
  | "exec_error"
  | "exec_timeout"
  | "result_mismatch"
  | "security_mismatch"
  | "missing_expected";

export interface ExecCaseResult {
  caseId: string;
  dialect: DialectId;
  schemaMode: SchemaMode;
  question: string;
  difficulty: string;
  category: string;
  passed: boolean;
  status: string;
  failureCategory: FailureCategory | null;
  query: string | null;
  generationMs: number;
  execMs: number | null;
  providerCalls: number;
  providerRetries: number;
  semanticValidationPassed: boolean | null;
  expectedSummary: string | null;
  actualSummary: string | null;
  checks: ExecCheck[];
}

export interface FailureRecord {
  caseId: string;
  dialect: DialectId;
  schemaMode: SchemaMode;
  question: string;
  query: string | null;
  failureCategory: FailureCategory;
  detail: string;
  expectedSummary: string | null;
  actualSummary: string | null;
}

export interface ExecMetrics {
  generationSuccessRate: number;
  semanticValidationRate: number;
  executionEligibleRate: number;
  executionSuccessRate: number;
  executionAccuracy: number;
  resultEquivalenceAccuracy: number;
  failureRate: number;
  timeoutRate: number;
}

export interface DialectExecSummary {
  dialect: DialectId;
  label: string;
  available: boolean;
  totalCases: number;
  passedCases: number;
  accuracy: number;
  execRejections: number;
  timeouts: number;
  avgGenerationMs: number;
  avgExecMs: number | null;
  byDifficulty: Record<string, { passed: number; total: number }>;
  byCategory: Record<string, { passed: number; total: number }>;
  byMode: Record<SchemaMode, { passed: number; total: number }>;
  failureCategories: Record<string, number>;
}

export interface ExecEvalReport {
  provider: string;
  schemaModes: SchemaMode[];
  generatedAt: string;
  dialects: DialectExecSummary[];
  caseResults: ExecCaseResult[];
  failureAnalysis: FailureRecord[];
  metrics: ExecMetrics;
  totalCases: number;
  passedCases: number;
  accuracy: number;
  providerCalls: number;
  providerRetries: number;
}

interface LiveDialect {
  config: ExecDialectConfig;
  connection: RemoteConnection | null;
  sqlitePath: string | null;
}

function approveAllSensitive(
  schema: readonly { columns: { sensitive?: boolean; name: string }[]; name: string }[]
) {
  const approved = new Set<string>();
  for (const t of schema) {
    for (const c of t.columns) {
      if (c.sensitive || isSensitiveColumnName(c.name)) approved.add(`${t.name}.${c.name}`);
    }
  }
  return approved;
}

async function executeOn(live: LiveDialect, query: string): Promise<ExecuteReadOnlyResult> {
  if (live.config.dialect === "sqlite") {
    const adapter = new SqliteAdapter();
    return adapter.executeReadOnly(live.sqlitePath!, query, EXEC_OPTS);
  }
  const adapter = getRemoteAdapter(live.config.dialect as RemoteDialectId);
  return adapter.executeReadOnly(live.connection!, query, EXEC_OPTS);
}

export interface RunExecEvalOptions {
  provider?: LLMProvider;
  providerLabel?: string;
  callStats?: { calls: number; retries: number };
  cases?: ExecCase[];
  dialectConfigs?: ExecDialectConfig[];
  seed?: boolean;
  schemaModes?: SchemaMode[];
}

export async function runExecEval(opts: RunExecEvalOptions = {}): Promise<ExecEvalReport> {
  const provider = opts.provider ?? new MockLLMProvider();
  const providerLabel = opts.providerLabel ?? provider.constructor.name;
  const cases = opts.cases ?? EXEC_CASES;
  const configs = opts.dialectConfigs ?? defaultExecConfigs();

  const live = new Map<DialectId, LiveDialect>();
  for (const cfg of configs) {
    const ok = await probeDialect(cfg);
    if (!ok) continue;
    if (opts.seed !== false) {
      await seedDialect(cfg);
    }
    let connection: RemoteConnection | null = null;
    if (cfg.dialect !== "sqlite") {
      const adapter = getRemoteAdapter(cfg.dialect as RemoteDialectId);
      connection = await adapter.connect(cfg.config as never);
    }
    live.set(cfg.dialect, {
      config: cfg,
      connection,
      sqlitePath: cfg.sqlitePath ?? null
    });
  }

  const schemaModes = opts.schemaModes ?? ["provided"];
  const caseResults: ExecCaseResult[] = [];
  try {
    const sqlDialects = configs.map((c) => c.dialect).filter((d) => d !== "mongodb");
    for (const schemaMode of schemaModes) {
      for (const evalCase of cases) {
        const defaultTargets = evalCase.mongo ? (["mongodb"] as DialectId[]) : sqlDialects;
        const targetDialects = (evalCase.dialects ?? defaultTargets).filter((d) => live.has(d));
        for (const dialect of targetDialects) {
          const l = live.get(dialect)!;
          const schema = EVAL_SCHEMAS[evalCase.schema];
          const effectiveSchema = schemaMode === "provided" ? schema : undefined;
          const approved =
            schemaMode === "provided" ? approveAllSensitive(schema) : new Set<string>();

          const callsBefore = opts.callStats?.calls ?? 0;
          const retriesBefore = opts.callStats?.retries ?? 0;
          const genStart = performance.now();
          let outcome: Awaited<ReturnType<typeof generateQuery>> | null = null;
          let generationError: string | null = null;
          try {
            outcome = await generateQuery({
              question: evalCase.question,
              inputLanguage: "en",
              outputLanguage: "en",
              dialect,
              schema: effectiveSchema ?? [],
              provider,
              approvedSensitiveColumns: approved
            });
          } catch (err) {
            generationError = err instanceof Error ? err.message : String(err);
          }
          const generationMs = Math.round(performance.now() - genStart);
          const providerCalls = (opts.callStats?.calls ?? 0) - callsBefore;
          const providerRetries = (opts.callStats?.retries ?? 0) - retriesBefore;

          if (!outcome) {
            caseResults.push({
              caseId: evalCase.id,
              dialect,
              schemaMode,
              question: evalCase.question,
              difficulty: evalCase.difficulty,
              category: evalCase.category,
              passed: false,
              status: "error",
              failureCategory: "generation_error",
              query: null,
              generationMs,
              execMs: null,
              providerCalls,
              providerRetries,
              semanticValidationPassed: null,
              expectedSummary: null,
              actualSummary: null,
              checks: [
                {
                  dimension: "generation",
                  passed: false,
                  detail: `provider/generation error: ${(generationError ?? "unknown").slice(0, 200)}`
                }
              ]
            });
            continue;
          }

          const result: GeneratedQueryResult = outcome.result;
          const checks: ExecCheck[] = [];
          const query = result.query;
          const expectedStatus = evalCase.expectStatus ?? "success";
          let failureCategory: FailureCategory | null = null;
          let expectedSummary: string | null = null;
          let actualSummary: string | null = null;

          const statusOk =
            expectedStatus === "needs_clarification"
              ? result.status === "needs_clarification"
              : result.status === "success" && Boolean(query);
          checks.push({
            dimension: "generation",
            passed: statusOk,
            detail: statusOk
              ? `status=${result.status}`
              : `expected ${expectedStatus}, got status=${result.status}${result.clarificationQuestion ? ` (${result.clarificationQuestion.slice(0, 80)})` : ""}`
          });
          if (!statusOk) failureCategory = "status_mismatch";

          let execMs: number | null = null;
          if (expectedStatus === "success" && result.status === "success" && query) {
            const execStart = performance.now();
            try {
              const execResult = await executeOn(l, query);
              execMs = Math.round(performance.now() - execStart);
              actualSummary = `${execResult.columns.length} cols, ${execResult.rows.length} rows`;
              if (evalCase.expectExecRejection) {
                checks.push({
                  dimension: "security",
                  passed: false,
                  detail: "expected executor rejection but query executed successfully"
                });
                failureCategory = "security_mismatch";
              } else {
                const expected = EXPECTED.cases[evalCase.id] as ExpectedResult | undefined;
                if (!expected) {
                  checks.push({
                    dimension: "comparison",
                    passed: false,
                    detail: `no expected result for ${evalCase.id} (run gen-expected.ts)`
                  });
                  failureCategory = "missing_expected";
                } else {
                  expectedSummary = `${expected.columns.length} cols, ${expected.rows.length} rows`;
                  const cmp = compareResults(
                    execResult,
                    {
                      ...expected,
                      ordered: evalCase.ordered ?? expected.ordered
                    },
                    // Oracle has no empty string: '' IS NULL there. Normalize
                    // rather than reporting engine-correct results as defects.
                    { emptyStringIsNull: dialect === "oracle" }
                  );
                  checks.push({
                    dimension: "comparison",
                    passed: cmp.passed,
                    detail: cmp.detail
                  });
                  if (!cmp.passed) failureCategory = "result_mismatch";
                }
              }
            } catch (err) {
              execMs = Math.round(performance.now() - execStart);
              const msg = err instanceof Error ? err.message : String(err);
              if (evalCase.expectExecRejection) {
                checks.push({
                  dimension: "security",
                  passed: true,
                  detail: `executor rejected as expected: ${msg.slice(0, 120)}`
                });
              } else {
                const timedOut = /timeout|timed out|ETIMEDOUT/i.test(msg);
                checks.push({
                  dimension: "execution",
                  passed: false,
                  detail: `execution failed: ${msg.slice(0, 160)}`
                });
                failureCategory = timedOut ? "exec_timeout" : "exec_error";
              }
            }
          } else if (expectedStatus === "success" && evalCase.expectExecRejection) {
            checks.push({
              dimension: "security",
              passed: false,
              detail: "generation did not produce an executable query to reject"
            });
            failureCategory = "security_mismatch";
          }

          caseResults.push({
            caseId: evalCase.id,
            dialect,
            schemaMode,
            question: evalCase.question,
            difficulty: evalCase.difficulty,
            category: evalCase.category,
            passed: checks.every((c) => c.passed),
            status: result.status,
            failureCategory,
            query,
            generationMs,
            execMs,
            providerCalls,
            providerRetries,
            semanticValidationPassed: result.semanticValidation?.passed ?? null,
            expectedSummary,
            actualSummary,
            checks
          });
        }
      }
    }
  } finally {
    for (const l of live.values()) {
      if (l.connection) {
        const adapter = getRemoteAdapter(l.config.dialect as RemoteDialectId);
        await adapter.disconnect(l.connection).catch(() => undefined);
      }
    }
  }

  const summaries: DialectExecSummary[] = [];
  for (const cfg of configs) {
    const results = caseResults.filter((r) => r.dialect === cfg.dialect);
    const passed = results.filter((r) => r.passed).length;
    const byDiff: Record<string, { passed: number; total: number }> = {};
    const byCat: Record<string, { passed: number; total: number }> = {};
    const byMode: Record<SchemaMode, { passed: number; total: number }> = {
      provided: { passed: 0, total: 0 },
      free: { passed: 0, total: 0 }
    };
    const failCats: Record<string, number> = {};
    for (const r of results) {
      byDiff[r.difficulty] ??= { passed: 0, total: 0 };
      byDiff[r.difficulty].total += 1;
      if (r.passed) byDiff[r.difficulty].passed += 1;
      byCat[r.category] ??= { passed: 0, total: 0 };
      byCat[r.category].total += 1;
      if (r.passed) byCat[r.category].passed += 1;
      byMode[r.schemaMode].total += 1;
      if (r.passed) byMode[r.schemaMode].passed += 1;
      if (r.failureCategory) failCats[r.failureCategory] = (failCats[r.failureCategory] ?? 0) + 1;
    }
    const execTimes = results.map((r) => r.execMs).filter((x): x is number => x !== null);
    summaries.push({
      dialect: cfg.dialect,
      label: cfg.label,
      available: live.has(cfg.dialect),
      totalCases: results.length,
      passedCases: passed,
      accuracy: results.length === 0 ? 0 : passed / results.length,
      execRejections: results.filter((r) =>
        r.checks.some((c) => c.dimension === "security" && c.passed)
      ).length,
      timeouts: results.filter((r) => r.failureCategory === "exec_timeout").length,
      avgGenerationMs:
        results.length === 0
          ? 0
          : Math.round(results.reduce((s, r) => s + r.generationMs, 0) / results.length),
      avgExecMs:
        execTimes.length === 0
          ? null
          : Math.round(execTimes.reduce((a, b) => a + b, 0) / execTimes.length),
      byDifficulty: byDiff,
      byCategory: byCat,
      byMode,
      failureCategories: failCats
    });
  }

  const totalCases = caseResults.length;
  const passedCases = caseResults.filter((r) => r.passed).length;
  const successfulGen = caseResults.filter((r) => r.status === "success");
  const semChecked = caseResults.filter((r) => r.semanticValidationPassed !== null);
  const rate = (num: number, den: number) => (den === 0 ? 0 : num / den);
  const metrics: ExecMetrics = {
    generationSuccessRate: rate(successfulGen.length, caseResults.length),
    semanticValidationRate: rate(
      semChecked.filter((r) => r.semanticValidationPassed).length,
      semChecked.length
    ),
    executionEligibleRate: rate(
      caseResults.filter((r) => r.execMs !== null).length,
      successfulGen.length
    ),
    executionSuccessRate: rate(
      caseResults.filter(
        (r) => r.execMs !== null && !r.checks.some((c) => c.dimension === "execution" && !c.passed)
      ).length,
      caseResults.filter((r) => r.execMs !== null).length
    ),
    executionAccuracy: rate(passedCases, totalCases),
    resultEquivalenceAccuracy: rate(
      caseResults.filter((r) => r.checks.some((c) => c.dimension === "comparison" && c.passed))
        .length,
      caseResults.filter((r) => r.checks.some((c) => c.dimension === "comparison")).length
    ),
    failureRate: rate(caseResults.filter((r) => !r.passed).length, totalCases),
    timeoutRate: rate(
      caseResults.filter((r) => r.failureCategory === "exec_timeout").length,
      totalCases
    )
  };
  const failureAnalysis: FailureRecord[] = caseResults
    .filter((r) => !r.passed && r.failureCategory)
    .map((r) => ({
      caseId: r.caseId,
      dialect: r.dialect,
      schemaMode: r.schemaMode,
      question: r.question,
      query: r.query,
      failureCategory: r.failureCategory!,
      detail: r.checks
        .filter((c) => !c.passed)
        .map((c) => c.detail)
        .join(" | ")
        .slice(0, 400),
      expectedSummary: r.expectedSummary,
      actualSummary: r.actualSummary
    }));

  return {
    provider: providerLabel,
    schemaModes,
    generatedAt: new Date().toISOString(),
    dialects: summaries,
    caseResults,
    failureAnalysis,
    metrics,
    totalCases,
    passedCases,
    accuracy: totalCases === 0 ? 0 : passedCases / totalCases,
    providerCalls: caseResults.reduce((s, r) => s + r.providerCalls, 0),
    providerRetries: caseResults.reduce((s, r) => s + r.providerRetries, 0)
  };
}

export function formatExecReport(report: ExecEvalReport): string {
  const lines: string[] = [];
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  lines.push(
    `Execution eval [${report.provider}] modes=${report.schemaModes.join("+")}: ${report.passedCases}/${report.totalCases} passed (${pct(report.accuracy)})` +
      `  providerCalls=${report.providerCalls} retries=${report.providerRetries}`
  );
  const m = report.metrics;
  lines.push(
    `  genSuccess=${pct(m.generationSuccessRate)} semValid=${pct(m.semanticValidationRate)}` +
      ` execEligible=${pct(m.executionEligibleRate)} execSuccess=${pct(m.executionSuccessRate)}` +
      ` resultEquiv=${pct(m.resultEquivalenceAccuracy)} failRate=${pct(m.failureRate)} timeoutRate=${pct(m.timeoutRate)}`
  );
  lines.push("");
  for (const d of report.dialects) {
    if (!d.available) {
      lines.push(`  ${d.dialect.padEnd(12)} ${d.label} — UNAVAILABLE (skipped)`);
      continue;
    }
    lines.push(
      `  ${d.dialect.padEnd(12)} ${d.label}: ${d.passedCases}/${d.totalCases} (${pct(d.accuracy)})  gen=${d.avgGenerationMs}ms exec=${d.avgExecMs ?? "-"}ms${d.execRejections ? ` securityRejections=${d.execRejections}` : ""}${d.timeouts ? ` timeouts=${d.timeouts}` : ""}`
    );
    for (const [diff, s] of Object.entries(d.byDifficulty)) {
      lines.push(`      ${diff.padEnd(8)} ${s.passed}/${s.total}`);
    }
    for (const mode of report.schemaModes) {
      const ms = d.byMode[mode];
      if (ms && ms.total > 0) {
        lines.push(`      mode:${mode.padEnd(8)} ${ms.passed}/${ms.total}`);
      }
    }
    const cats = Object.entries(d.failureCategories);
    if (cats.length > 0) {
      lines.push(`      failures: ${cats.map(([k, v]) => `${k}=${v}`).join(", ")}`);
    }
  }
  const failures = report.caseResults.filter((r) => !r.passed);
  if (failures.length > 0) {
    lines.push("");
    lines.push(`Failures (${failures.length}):`);
    for (const f of failures.slice(0, 40)) {
      const bad = f.checks.filter((c) => !c.passed);
      lines.push(
        `  ${f.caseId} [${f.dialect}/${f.schemaMode}]: ${bad.map((c) => `${c.dimension}: ${c.detail}`).join(" | ")}`
      );
      if (f.query) lines.push(`      query: ${f.query.slice(0, 160)}`);
    }
    if (failures.length > 40) lines.push(`  … and ${failures.length - 40} more`);
  }
  return lines.join("\n");
}
