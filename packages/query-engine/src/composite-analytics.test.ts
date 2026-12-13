import type { SchemaTable, SemanticIR } from "@text-to-sql/shared";
import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { retrieveRelevantSchema } from "./schema-retriever.js";
import { buildSemanticIr } from "./semantic-ir-builder.js";
import { validateSemanticCoverage } from "./semantic-validator.js";
import type { GenerationRequest } from "./types.js";

const shopSchema: SchemaTable[] = [
  {
    name: "customers",
    columns: [
      { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
      { name: "name", type: "TEXT", nullable: false, primaryKey: false, sensitive: false },
      { name: "city", type: "TEXT", nullable: true, primaryKey: false, sensitive: false },
      { name: "email", type: "TEXT", nullable: true, primaryKey: false, sensitive: false }
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 50,
    isView: false
  },
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
      {
        name: "customer_id",
        type: "INTEGER",
        nullable: true,
        primaryKey: false,
        sensitive: false
      },
      { name: "order_id", type: "TEXT", nullable: true, primaryKey: false, sensitive: false },
      { name: "amount", type: "NUMERIC", nullable: true, primaryKey: false, sensitive: false },
      { name: "status", type: "TEXT", nullable: true, primaryKey: false, sensitive: false },
      { name: "order_date", type: "DATE", nullable: true, primaryKey: false, sensitive: false }
    ],
    foreignKeys: [{ column: "customer_id", referencesTable: "customers", referencesColumn: "id" }],
    indexes: [],
    approxRowCount: 500,
    isView: false
  }
];

const provider = new MockLLMProvider();

function request(question: string, overrides: Partial<GenerationRequest> = {}): GenerationRequest {
  return {
    question,
    inputLanguage: "en",
    outputLanguage: "en",
    dialect: "sqlite",
    schema: retrieveRelevantSchema(question, shopSchema, "sqlite"),
    priorIr: null,
    ...overrides
  };
}

const RANKED_SPEND_QUESTION =
  "For each city, rank customers by the total amount they spent on completed orders. " +
  "Only include customers whose total spend exceeds 3000. " +
  "Show SUM(amount), COUNT(order_id), AVG(amount).";

describe("composite analytics — IR grounding", () => {
  it("captures join, grouping, aggregates, having and window partition for ranked spend", () => {
    const { ir, groundingFailed } = buildSemanticIr(RANKED_SPEND_QUESTION, shopSchema, "sqlite");
    expect(groundingFailed).toBe(false);

    expect(ir.entity).toBe("customers");
    expect(ir.joins?.some((j) => j.table === "orders")).toBe(true);
    expect(ir.groupBy.length).toBeGreaterThan(0);
    expect(ir.groupBy[0]).toContain("customers");
    expect(ir.aggFn).toBe("SUM");
    expect(ir.metric).toBe("orders.amount");

    const havingSql = (ir.having ?? []).map((h) => `${h.column}${h.op}${h.value}`).join(" ");
    expect(havingSql).toContain("SUM");
    expect(havingSql).toContain("3000");

    const win = (ir.windows ?? []).find((w) => /ROW_NUMBER|RANK/.test(w.fn));
    expect(win).toBeTruthy();
    expect(win!.partitionBy?.some((p) => p.includes("city"))).toBe(true);

    const extraFns = (ir.extraAggs ?? []).map((e) => e.fn);
    expect(extraFns).toContain("COUNT");
    expect(extraFns).toContain("AVG");
  });

  it("does not emit the aggregate threshold as a row-level filter", () => {
    const { ir } = buildSemanticIr(RANKED_SPEND_QUESTION, shopSchema, "sqlite");
    const bad = (ir.filters ?? []).filter(
      (f) =>
        /amount/i.test(f.column) &&
        [">", ">=", "<", "<="].includes(f.op) &&
        Number(f.value.replace(/[,\s]/g, "")) === 3000
    );
    expect(bad).toEqual([]);
  });

  it("keeps status filter bound to the correct table column", () => {
    const { ir } = buildSemanticIr(RANKED_SPEND_QUESTION, shopSchema, "sqlite");
    const statusFilter = (ir.filters ?? []).find((f) => /status/i.test(f.column));
    expect(statusFilter).toBeTruthy();
    expect(statusFilter!.column.split(".").pop()).toBe("status");
    expect(statusFilter!.value).toMatch(/completed/i);
  });
});

describe("composite analytics — generated SQL", () => {
  it("produces JOIN + GROUP BY + aggregates + HAVING + PARTITION BY", async () => {
    const res = await provider.generate(request(RANKED_SPEND_QUESTION));
    expect(res.status).toBe("success");
    const sql = res.query!;

    expect(sql).toMatch(/JOIN\s+orders/i);
    expect(sql).toMatch(/FROM\s+customers/i);
    expect(sql).toMatch(/GROUP\s+BY/i);
    expect(sql).toMatch(/SUM\s*\(/i);
    expect(sql).toMatch(/COUNT\s*\(/i);
    expect(sql).toMatch(/AVG\s*\(/i);
    expect(sql).toMatch(/HAVING/i);
    expect(sql).toMatch(/SUM\s*\([^)]*amount[^)]*\)\s*>\s*3000/i);
    expect(sql).toMatch(/PARTITION\s+BY/i);
    expect(sql).toMatch(/city/i);
    expect(sql).toMatch(/status[^)]*completed/i);
    expect(sql).not.toMatch(/city[^)]*completed/i);
    expect(sql).not.toMatch(/WHERE[^)]*amount\s*>\s*3000/i);
  });

  it("passes semantic validation against the enriched plan", async () => {
    const res = await provider.generate(request(RANKED_SPEND_QUESTION));
    const validation = validateSemanticCoverage(
      res.ir,
      res.query,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(validation.issues).toEqual([]);
    expect(validation.passed).toBe(true);
  });
});

describe("semantic coverage — question consistency", () => {
  const plan = buildSemanticIr(RANKED_SPEND_QUESTION, shopSchema, "sqlite").ir;

  it("flags SQL missing the required JOIN", () => {
    const bad =
      "SELECT customers.city, SUM(orders.amount) AS total FROM customers " +
      "GROUP BY customers.city HAVING SUM(orders.amount) > 3000";
    const v = validateSemanticCoverage(
      plan,
      bad,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /JOIN/i.test(i))).toBe(true);
  });

  it("flags SQL missing GROUP BY for a per-dimension aggregate question", () => {
    const bad =
      "SELECT * FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' LIMIT 100";
    const v = validateSemanticCoverage(
      plan,
      bad,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /GROUP BY|aggregate|JOIN|PARTITION/i.test(i))).toBe(true);
  });

  it("flags semantically unrelated but syntactically valid SQL", () => {
    const unrelated = "SELECT id, name FROM customers ORDER BY name LIMIT 10";
    const v = validateSemanticCoverage(
      plan,
      unrelated,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.length).toBeGreaterThan(0);
  });

  it("flags missing aggregate functions required by the question", () => {
    const noAgg =
      "SELECT customers.name, orders.amount FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' GROUP BY customers.name HAVING COUNT(*) > 3000";
    const v = validateSemanticCoverage(
      plan,
      noAgg,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /SUM|AVG/i.test(i))).toBe(true);
  });

  it("flags window functions missing PARTITION BY", () => {
    const noPartition =
      "SELECT customers.name, SUM(orders.amount) AS s, ROW_NUMBER() OVER (ORDER BY SUM(orders.amount) DESC) AS rank " +
      "FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' GROUP BY customers.name HAVING SUM(orders.amount) > 3000";
    const v = validateSemanticCoverage(
      plan,
      noPartition,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /PARTITION/i.test(i))).toBe(true);
  });

  it("flags wildcard selection that omits the required aggregate columns", () => {
    const star =
      "SELECT * FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' GROUP BY customers.city " +
      "HAVING SUM(orders.amount) > 3000";
    const v = validateSemanticCoverage(
      plan,
      star,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /COUNT|AVG/i.test(i))).toBe(true);
  });

  it("does not demand GROUP BY when the plan delegates grouping to a CTE", () => {
    const ctePlan: SemanticIR = {
      intent: "top_n",
      entity: "orders",
      metric: null,
      sortDirection: null,
      limit: null,
      filters: [],
      groupBy: [],
      dateRange: null,
      windows: [
        {
          fn: "ROW_NUMBER",
          partitionBy: ["orders.customer_id"],
          orderBy: "orders.amount DESC",
          alias: "rn"
        }
      ],
      ctes: [
        {
          name: "ranked",
          kind: "ranked_rows",
          table: "orders",
          windows: [
            {
              fn: "ROW_NUMBER",
              partitionBy: ["orders.customer_id"],
              orderBy: "orders.amount DESC",
              alias: "rn"
            }
          ],
          outerWhere: [{ column: "rn", op: "<=", value: "2" }]
        }
      ]
    };
    const cteSql =
      "WITH ranked AS (" +
      "SELECT orders.id, orders.customer_id, orders.amount, " +
      "SUM(orders.amount) OVER (PARTITION BY orders.customer_id) AS total_spend, " +
      "ROW_NUMBER() OVER (PARTITION BY orders.customer_id ORDER BY orders.amount DESC) AS rn " +
      "FROM orders) " +
      "SELECT * FROM ranked WHERE rn <= 2";
    const question = "For each customer show the top 2 orders by total spend.";
    const v = validateSemanticCoverage(ctePlan, cteSql, "sqlite", "sql", question, shopSchema);
    expect(v.issues.some((i) => /GROUP BY/i.test(i))).toBe(false);
  });

  it("passes a correct hand-written query", () => {
    const good =
      "SELECT customers.name, customers.city, SUM(orders.amount) AS total_spend, " +
      "COUNT(orders.order_id) AS order_count, AVG(orders.amount) AS avg_amount, " +
      "ROW_NUMBER() OVER (PARTITION BY customers.city ORDER BY SUM(orders.amount) DESC) AS rank " +
      "FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' GROUP BY customers.id, customers.name, customers.city " +
      "HAVING SUM(orders.amount) > 3000 ORDER BY total_spend DESC";
    const v = validateSemanticCoverage(
      plan,
      good,
      "sqlite",
      "sql",
      RANKED_SPEND_QUESTION,
      shopSchema
    );
    expect(v.issues).toEqual([]);
    expect(v.passed).toBe(true);
  });
});
