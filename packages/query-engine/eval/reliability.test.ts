import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { SqliteAdapter } from "@text-to-sql/database-adapters";
import type { SchemaTable } from "@text-to-sql/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { LLMProvider } from "../src/llm-provider.js";
import { MockLLMProvider } from "../src/mock-llm-provider.js";
import { generateQuery } from "../src/query-generator.js";
import { sampleSchema } from "../src/test-fixtures.js";
import type { GenerationRequest, ProviderResponse } from "../src/types.js";

import { defaultExecConfigs, seedDialect } from "./execution/seed-dialects.js";
import { EVAL_SCHEMAS } from "./schemas.js";

const EXEC_OPTS = { timeoutMs: 10000, maxRows: 5000, maxResultBytes: 4 * 1024 * 1024 };

function approveAll(schema: readonly SchemaTable[]): Set<string> {
  const approved = new Set<string>();
  for (const t of schema) {
    for (const c of t.columns) {
      if (c.sensitive) approved.add(`${t.name}.${c.name}`);
    }
  }
  return approved;
}

function baseOptions(provider: LLMProvider, schema: readonly SchemaTable[] = sampleSchema) {
  return {
    question: "Show average salary by department.",
    inputLanguage: "en" as const,
    outputLanguage: "en" as const,
    dialect: "sqlite" as const,
    schema: [...schema],
    provider,
    approvedSensitiveColumns: approveAll(schema)
  };
}

function okResponse(query: string, over: Partial<ProviderResponse> = {}): ProviderResponse {
  return {
    status: "success",
    dialect: "sqlite",
    queryType: "SELECT",
    query,
    explanation: null,
    tablesUsed: ["employees"],
    columnsUsed: ["salary", "department_id"],
    assumptions: [],
    needsClarification: false,
    clarificationQuestion: null,
    confidence: 0.9,
    warnings: [],
    ir: null,
    ...over
  };
}

describe("generateQuery — concurrency", () => {
  it("handles 16 parallel generations without shared-state corruption", async () => {
    const provider = new MockLLMProvider();
    const questions = [
      "Show average salary by department.",
      "How many employees are there?",
      "Show employees hired in 2024.",
      "List departments."
    ];
    const outcomes = await Promise.all(
      Array.from({ length: 16 }, (_, i) =>
        generateQuery({
          ...baseOptions(provider),
          question: questions[i % questions.length]!
        })
      )
    );
    for (const o of outcomes) {
      expect(o.result.status).toBe("success");
      expect(o.result.query).toBeTruthy();
    }
    const ids = new Set(outcomes.map((o) => o.result.queryId));
    expect(ids.size).toBe(16);
  });

  it("handles a large schema without degradation", async () => {
    const wideSchema: SchemaTable[] = Array.from({ length: 40 }, (_, i) => ({
      name: `metrics_table_${i}`,
      columns: Array.from({ length: 30 }, (_, j) => ({
        name: `col_${j}`,
        type: j % 3 === 0 ? "NUMERIC" : "TEXT",
        nullable: true,
        primaryKey: j === 0,
        sensitive: false
      })),
      foreignKeys: [],
      indexes: [],
      approxRowCount: 10,
      isView: false
    }));
    const provider = new MockLLMProvider();
    const out = await generateQuery({
      ...baseOptions(provider, [...sampleSchema, ...wideSchema]),
      question: "Show average salary by department."
    });
    expect(out.result.status).toBe("success");
  });
});

describe("generateQuery — provider failure modes", () => {
  it("propagates provider exceptions to the caller", async () => {
    const failing: LLMProvider = {
      name: "failing",
      generate: async () => {
        throw new Error("provider exploded");
      }
    };
    await expect(generateQuery(baseOptions(failing))).rejects.toThrow("provider exploded");
  });

  it("treats a garbage query as a semantic-validation failure and retries once", async () => {
    let calls = 0;
    const garbage: LLMProvider = {
      name: "garbage",
      generate: async (_req: GenerationRequest) => {
        calls += 1;
        return okResponse("THIS IS NOT SQL", {
          columnsUsed: [],
          tablesUsed: []
        });
      }
    };
    const out = await generateQuery(baseOptions(garbage));
    expect(calls).toBe(2);
    expect(out.result.executionEligible).toBe(false);
    expect(out.result.warnings.some((w) => /semantic validation/i.test(w))).toBe(true);
  });

  it("does not loop forever when the provider keeps returning invalid SQL", async () => {
    let calls = 0;
    const alwaysBad: LLMProvider = {
      name: "alwaysBad",
      generate: async () => {
        calls += 1;
        return okResponse("SELECT wrong_col FROM nowhere", { tablesUsed: [], columnsUsed: [] });
      }
    };
    const out = await generateQuery(baseOptions(alwaysBad));
    expect(calls).toBeLessThanOrEqual(2);
    expect(out.result.status).toBe("success");
    expect(out.result.executionEligible).toBe(false);
  });

  it("passes through needs_clarification responses unchanged", async () => {
    const clarifying: LLMProvider = {
      name: "clarifying",
      generate: async () =>
        okResponse(null as unknown as string, {
          status: "needs_clarification",
          query: null,
          needsClarification: true,
          clarificationQuestion: "Which department did you mean?"
        })
    };
    const out = await generateQuery(baseOptions(clarifying));
    expect(out.result.status).toBe("needs_clarification");
    expect(out.result.clarificationQuestion).toContain("department");
  });
});

describe("sqlite executor — read-only enforcement and limits", () => {
  let dbPath: string;
  let workDir: string;

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), "qp-reliability-"));
    const cfg = defaultExecConfigs().find((c) => c.dialect === "sqlite")!;
    cfg.sqlitePath = path.join(workDir, "eval.db");
    dbPath = cfg.sqlitePath;
    await seedDialect(cfg);
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("executes concurrent read-only queries correctly", async () => {
    const adapter = new SqliteAdapter();
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        adapter.executeReadOnly(dbPath, "SELECT COUNT(*) AS c FROM orders", EXEC_OPTS)
      )
    );
    for (const r of results) {
      expect(r.rows[0]).toEqual([40]);
    }
  });

  it("rejects write statements even under the read-only path", async () => {
    const adapter = new SqliteAdapter();
    await expect(
      adapter.executeReadOnly(dbPath, "DELETE FROM orders", EXEC_OPTS)
    ).rejects.toThrow();
    await expect(
      adapter.executeReadOnly(dbPath, "INSERT INTO orders (id) VALUES (999)", EXEC_OPTS)
    ).rejects.toThrow();
    const res = await adapter.executeReadOnly(
      dbPath,
      "SELECT COUNT(*) AS c FROM orders",
      EXEC_OPTS
    );
    expect(res.rows[0]).toEqual([40]);
  });

  it("enforces the row cap on large result sets", async () => {
    const adapter = new SqliteAdapter();
    const res = await adapter.executeReadOnly(dbPath, "SELECT * FROM order_items", {
      ...EXEC_OPTS,
      maxRows: 7
    });
    expect(res.rows.length).toBeLessThanOrEqual(7);
  });

  it("rejects multiple statements", async () => {
    const adapter = new SqliteAdapter();
    await expect(
      adapter.executeReadOnly(dbPath, "SELECT 1; DROP TABLE orders;", EXEC_OPTS)
    ).rejects.toThrow();
  });
});

describe("eval schemas", () => {
  it("exposes both eval schemas for reuse", () => {
    expect(EVAL_SCHEMAS.hr.length).toBeGreaterThan(0);
    expect(EVAL_SCHEMAS.ecommerce.length).toBeGreaterThan(0);
  });
});
