/* eslint-disable no-console -- CLI tooling: stdout is the output channel */

import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { SqliteAdapter } from "@text-to-sql/database-adapters";
import { getRemoteAdapter } from "@text-to-sql/database-adapters";

import type { ExpectedColumn, ExpectedResult } from "./compare.js";
import { EXEC_CASES, type ExpectedResultsFile } from "./exec-cases.js";
import { defaultExecConfigs, seedDialect } from "./seed-dialects.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.join(__dirname, "expected-results.json");

const EXEC_OPTS = { timeoutMs: 15000, maxRows: 5000, maxResultBytes: 4 * 1024 * 1024 };

const AGG_PREFIXES = ["sum", "avg", "total", "count", "max", "min", "average"];

// Generated SQL and gold SQL name aggregate columns differently across
// providers (e.g. gold `total_salary` vs mock `sum_salary`). Emit alias
// variants so result comparison is name-tolerant without weakening row checks.
function columnSpecs(names: string[]): Array<string | ExpectedColumn> {
  return names.map((name) => {
    const m = name.match(/^(total|sum|avg|average|max|min|count|cnt)_(.+)$/i);
    if (m) {
      const candidates = new Set([m[2], m[1]]);
      const aliases = new Set<string>();
      for (const c of candidates) {
        for (const pre of AGG_PREFIXES) aliases.add(`${pre}_${c}`);
        aliases.add(c);
      }
      if (/count$/i.test(name)) aliases.add("count");
      return { name, aliases: [...aliases] };
    }
    if (/_count$/i.test(name)) return { name, aliases: ["count"] };
    return name;
  });
}

async function main(): Promise<void> {
  const configs = defaultExecConfigs();
  const sqliteCfg = configs.find((c) => c.dialect === "sqlite")!;
  const mongoCfg = configs.find((c) => c.dialect === "mongodb")!;

  console.log("Seeding SQLite eval database…");
  await seedDialect(sqliteCfg);

  const cases: Record<string, ExpectedResult> = {};
  const sqlite = new SqliteAdapter();

  for (const evalCase of EXEC_CASES) {
    if (evalCase.mongo || evalCase.expectStatus === "needs_clarification" || !evalCase.goldSql) {
      continue;
    }
    const res = await sqlite.executeReadOnly(sqliteCfg.sqlitePath!, evalCase.goldSql, EXEC_OPTS);
    cases[evalCase.id] = {
      columns: columnSpecs(res.columns.map((c) => c.name)),
      rows: res.rows,
      ordered: evalCase.ordered
    };
    console.log(`  ${evalCase.id}: ${res.rows.length} rows × ${res.columns.length} cols`);
  }

  try {
    const adapter = getRemoteAdapter("mongodb");
    const conn = await adapter.connect(mongoCfg.config as never);
    try {
      await seedDialect(mongoCfg);
      for (const evalCase of EXEC_CASES.filter((c) => c.mongo)) {
        if (!evalCase.mongoSpec) continue;
        const spec = JSON.stringify(evalCase.mongoSpec);
        const res = await adapter.executeReadOnly(conn, spec, EXEC_OPTS);
        cases[evalCase.id] = {
          columns: columnSpecs(res.columns.map((c) => c.name)),
          rows: res.rows,
          ordered: evalCase.ordered
        };
        console.log(
          `  ${evalCase.id}: ${res.rows.length} rows × ${res.columns.length} cols (mongo)`
        );
      }
    } finally {
      await adapter.disconnect(conn);
    }
  } catch (err) {
    console.log(
      `  (mongo unreachable — mongo expected results skipped: ${(err as Error).message})`
    );
  }

  const out: ExpectedResultsFile = {
    generatedAt: new Date().toISOString(),
    goldSqliteVersion: "node:sqlite",
    cases
  };
  writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n");
  console.log(`Wrote ${Object.keys(cases).length} expected results → ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
