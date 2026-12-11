/**
 * Phase 18 performance benchmark.
 *
 * Measures end-to-end query-generation latency (Natural Language → SQL/IR)
 * and read-only execution latency against seeded eval databases.
 *
 * Usage:
 *   tsx eval/benchmark.ts [--iterations 20] [--exec-iterations 10] [--dialects sqlite,postgresql,mysql,mongodb]
 *   EVAL_NO_SEED=1 tsx eval/benchmark.ts   # reuse existing seeded databases
 */
import { getRemoteAdapter, SqliteAdapter } from "@querypilot/database-adapters";
import { isSensitiveColumnName } from "@querypilot/security";
import type { DialectId, RemoteConnection, RemoteDialectId } from "@querypilot/shared";

import { MockLLMProvider } from "../src/mock-llm-provider.js";
import { generateQuery } from "../src/query-generator.js";

import type { ExecCase } from "./execution/exec-cases.js";
import {
  defaultExecConfigs,
  probeDialect,
  seedDialect,
  type ExecDialectConfig
} from "./execution/seed-dialects.js";
import { EVAL_SCHEMAS } from "./schemas.js";

const EXEC_OPTS = { timeoutMs: 10_000, maxRows: 1_000, maxResultBytes: 5_000_000 };

interface Stats {
  count: number;
  min: number;
  p50: number;
  p95: number;
  max: number;
  mean: number;
}

function summarize(samples: number[]): Stats {
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  return {
    count: sorted.length,
    min: sorted[0] ?? 0,
    p50: pick(0.5),
    p95: pick(0.95),
    max: sorted[sorted.length - 1] ?? 0,
    mean: sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length)
  };
}

function fmt(s: Stats): string {
  return `n=${s.count} min=${s.min.toFixed(1)}ms p50=${s.p50.toFixed(1)}ms p95=${s.p95.toFixed(1)}ms max=${s.max.toFixed(1)}ms mean=${s.mean.toFixed(1)}ms`;
}

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const ITERATIONS = Number(argValue("--iterations") ?? 20);
const EXEC_ITERATIONS = Number(argValue("--exec-iterations") ?? 5);
const dialectArg = argValue("--dialects");
const wantedDialects = dialectArg ? dialectArg.split(",").map((s) => s.trim()) : null;

// Representative spread: a few cases per difficulty that generate successfully.
const BENCH_QUESTIONS: Array<{ difficulty: string; question: string; schema: ExecCase["schema"] }> =
  [
    { difficulty: "easy", question: "Show all employees.", schema: "hr" },
    { difficulty: "easy", question: "Count the employees.", schema: "hr" },
    { difficulty: "medium", question: "Show employees with their departments.", schema: "hr" },
    { difficulty: "medium", question: "What is the average salary per department?", schema: "hr" },
    {
      difficulty: "hard",
      question: "Rank employees by salary within each department.",
      schema: "hr"
    },
    {
      difficulty: "hard",
      question: "Show the top 3 highest paid employees in each department.",
      schema: "hr"
    },
    {
      difficulty: "expert",
      question: "Show each department's average salary compared to the company average.",
      schema: "hr"
    }
  ];

async function main() {
  const configs = defaultExecConfigs().filter(
    (c) => !wantedDialects || wantedDialects.includes(c.dialect)
  );
  const live = new Map<
    DialectId,
    { config: ExecDialectConfig; connection: RemoteConnection | null; sqlitePath: string | null }
  >();
  for (const cfg of configs) {
    if (!(await probeDialect(cfg))) {
      console.log(`skip ${cfg.dialect}: unavailable`);
      continue;
    }
    if (process.env.EVAL_NO_SEED !== "1") await seedDialect(cfg);
    let connection: RemoteConnection | null = null;
    if (cfg.dialect !== "sqlite") {
      connection = await getRemoteAdapter(cfg.dialect as RemoteDialectId).connect(
        cfg.config as never
      );
    }
    live.set(cfg.dialect, { config: cfg, connection, sqlitePath: cfg.sqlitePath ?? null });
  }

  const provider = new MockLLMProvider();
  const genSamples: number[] = [];
  const execSamplesByDialect = new Map<DialectId, number[]>();
  const generatedSqlite: string[] = [];

  console.log(
    `Benchmark: ${ITERATIONS} gen iterations/question, ${EXEC_ITERATIONS} exec iterations/query`
  );
  console.log("=".repeat(100));

  for (const q of BENCH_QUESTIONS) {
    const schema = EVAL_SCHEMAS[q.schema];
    const approved = new Set<string>();
    for (const t of schema) {
      for (const c of t.columns) {
        if (c.sensitive || isSensitiveColumnName(c.name)) approved.add(`${t.name}.${c.name}`);
      }
    }

    // Warm-up + timing: generation on sqlite dialect (engine cost is dialect-independent).
    let query: string | null = null;
    for (let i = 0; i < ITERATIONS; i++) {
      const t0 = performance.now();
      const outcome = await generateQuery({
        question: q.question,
        inputLanguage: "en",
        outputLanguage: "en",
        dialect: "sqlite",
        schema,
        provider,
        approvedSensitiveColumns: approved
      });
      genSamples.push(performance.now() - t0);
      if (outcome.result.status === "success" && outcome.result.query) {
        query = outcome.result.query;
      }
    }
    console.log(
      `[gen] ${q.difficulty.padEnd(6)} ${q.question.slice(0, 60).padEnd(62)} ${fmt(summarize(genSamples.splice(0)))}  sql=${(query ?? "NONE").slice(0, 60)}`
    );

    if (!query || !live.has("sqlite")) continue;
    generatedSqlite.push(query);

    // Execution benchmark on each live SQL dialect that supports the query.
    for (const [dialect, l] of live) {
      if (dialect === "mongodb") continue;
      const samples = execSamplesByDialect.get(dialect) ?? [];
      const adapter =
        dialect === "sqlite" ? new SqliteAdapter() : getRemoteAdapter(dialect as RemoteDialectId);
      for (let i = 0; i < EXEC_ITERATIONS; i++) {
        const t0 = performance.now();
        try {
          if (dialect === "sqlite") {
            await adapter.executeReadOnly(l.sqlitePath!, query, EXEC_OPTS);
          } else {
            await adapter.executeReadOnly(l.connection!, query, EXEC_OPTS);
          }
          samples.push(performance.now() - t0);
        } catch {
          // dialect-specific syntax failures are skipped, not timed
        }
      }
      execSamplesByDialect.set(dialect, samples);
    }
  }

  console.log("=".repeat(100));
  console.log("EXECUTION latency (per generated query, successful runs only)");
  for (const [dialect, samples] of execSamplesByDialect) {
    if (samples.length > 0) console.log(`  ${dialect.padEnd(12)} ${fmt(summarize(samples))}`);
  }

  for (const [dialect, l] of live) {
    if (l.connection && dialect !== "sqlite") {
      await getRemoteAdapter(dialect as RemoteDialectId).disconnect(l.connection);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
