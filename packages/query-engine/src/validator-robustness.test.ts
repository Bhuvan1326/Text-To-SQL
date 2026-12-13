import type { SemanticIR } from "@text-to-sql/shared";
import { describe, expect, it } from "vitest";

import { validateSemanticCoverage } from "./semantic-validator.js";

interface TestColumn {
  name: string;
  type: string;
}
interface TestTable {
  name: string;
  columns: TestColumn[];
  foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
}

const shopTables: TestTable[] = [
  {
    name: "customers",
    columns: [
      { name: "id", type: "INTEGER" },
      { name: "name", type: "TEXT" },
      { name: "city", type: "TEXT" },
      { name: "email", type: "TEXT" }
    ],
    foreignKeys: []
  },
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER" },
      { name: "customer_id", type: "INTEGER" },
      { name: "order_id", type: "TEXT" },
      { name: "amount", type: "NUMERIC" },
      { name: "status", type: "TEXT" },
      { name: "order_date", type: "DATE" }
    ],
    foreignKeys: [{ column: "customer_id", referencesTable: "customers", referencesColumn: "id" }]
  }
];

const ambiguousTables: TestTable[] = [
  {
    name: "customers",
    columns: [
      { name: "id", type: "INTEGER" },
      { name: "name", type: "TEXT" },
      { name: "status", type: "TEXT" }
    ],
    foreignKeys: []
  },
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER" },
      { name: "customer_id", type: "INTEGER" },
      { name: "status", type: "TEXT" }
    ],
    foreignKeys: [{ column: "customer_id", referencesTable: "customers", referencesColumn: "id" }]
  }
];

function basePlan(overrides: Partial<SemanticIR> = {}): SemanticIR {
  return {
    intent: "aggregate",
    entity: "customers",
    metric: "orders.amount",
    sortDirection: null,
    limit: null,
    filters: [{ column: "orders.status", op: "=", value: "'completed'" }],
    groupBy: ["customers.city"],
    dateRange: null,
    joins: [{ table: "orders", kind: "inner", on: "orders.customer_id = customers.id" }],
    having: [{ column: "SUM(orders.amount)", op: ">", value: "3000" }],
    orderBy: [{ expr: "total", direction: "desc" }],
    ...overrides
  };
}

function check(
  plan: SemanticIR,
  sql: string,
  question = "Show total spend by city for completed orders having total over 3000.",
  tables: readonly TestTable[] = shopTables
) {
  return validateSemanticCoverage(plan, sql, "sqlite", "sql", question, tables);
}

describe("semantic validator — false-positive resistance", () => {
  it("accepts a CTE-based query without requiring GROUP BY in the outer query", () => {
    const plan = basePlan({
      groupBy: [],
      joins: undefined,
      having: undefined,
      ctes: [
        {
          name: "spend",
          kind: "group_lookup",
          table: "orders",
          groupBy: ["orders.customer_id"],
          aggs: [{ fn: "SUM", column: "orders.amount", alias: "total" }],
          joinOn: "customers.id = spend.customer_id",
          outerWhere: [{ column: "spend.total", op: ">", value: "3000" }]
        }
      ]
    });
    const sql =
      "WITH spend AS (SELECT customer_id, SUM(amount) AS total FROM orders GROUP BY customer_id) " +
      "SELECT customers.city, spend.total FROM customers JOIN spend ON customers.id = spend.customer_id " +
      "WHERE spend.total > 3000";
    const v = check(plan, sql);
    expect(v.issues.filter((i) => /GROUP BY/.test(i))).toEqual([]);
  });

  it("accepts a subquery that references the required table instead of an explicit JOIN", () => {
    const plan = basePlan({ groupBy: [], having: undefined, orderBy: undefined });
    const sql =
      "SELECT customers.name, customers.city FROM customers " +
      "WHERE customers.id IN (SELECT customer_id FROM orders WHERE status = 'completed')";
    const v = check(plan, sql);
    expect(v.issues.filter((i) => /JOIN/.test(i))).toEqual([]);
  });

  it("accepts reversed join order (driving table first)", () => {
    const plan = basePlan({ groupBy: [], having: undefined, orderBy: undefined });
    const sql =
      "SELECT customers.name FROM orders JOIN customers ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed'";
    const v = check(plan, sql);
    expect(v.issues.filter((i) => /JOIN/.test(i))).toEqual([]);
  });

  it("accepts table aliases and unqualified unique columns", () => {
    const plan = basePlan({
      groupBy: [],
      having: undefined,
      orderBy: undefined,
      metric: null
    });
    const sql =
      "SELECT c.name, o.amount FROM customers c JOIN orders o ON o.customer_id = c.id " +
      "WHERE status = 'completed'";
    const v = check(plan, sql, "List completed orders with customer names.", shopTables);
    expect(v.issues).toEqual([]);
  });

  it("accepts quoted identifiers", () => {
    const plan = basePlan({
      groupBy: [],
      having: undefined,
      orderBy: undefined,
      metric: null
    });
    const sql =
      'SELECT "customers"."name" FROM "customers" JOIN "orders" ON "orders"."customer_id" = "customers"."id" ' +
      'WHERE "orders"."status" = \'completed\'';
    const v = check(plan, sql, "List completed orders with customer names.", shopTables);
    expect(v.issues).toEqual([]);
  });

  it("accepts RANK/DENSE_RANK as alternatives to ROW_NUMBER for ranking plans", () => {
    const plan = basePlan({
      groupBy: [],
      having: undefined,
      orderBy: undefined,
      windows: [
        {
          fn: "ROW_NUMBER",
          partitionBy: ["customers.city"],
          orderBy: "orders.amount DESC",
          alias: "rank"
        }
      ]
    });
    const sql =
      "SELECT customers.name, RANK() OVER (PARTITION BY customers.city ORDER BY SUM(orders.amount) DESC) AS rank " +
      "FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' GROUP BY customers.name, customers.city";
    const v = check(plan, sql);
    expect(v.issues.filter((i) => /window function/i.test(i))).toEqual([]);
  });

  it("accepts GROUP BY on an unambiguous unqualified column", () => {
    const plan = basePlan({ having: undefined, orderBy: undefined });
    const sql =
      "SELECT city, SUM(orders.amount) AS total FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' GROUP BY city HAVING SUM(orders.amount) > 3000";
    const v = check(plan, sql);
    expect(v.issues.filter((i) => /GROUP BY/.test(i))).toEqual([]);
  });
});

describe("semantic validator — false-negative resistance", () => {
  it("rejects an unqualified filter column when the name is ambiguous across tables", () => {
    const plan = basePlan({ groupBy: [], having: undefined, orderBy: undefined });
    const sql =
      "SELECT customers.name FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE status = 'completed'";
    const v = check(plan, sql, undefined, ambiguousTables);
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /orders\.status/.test(i))).toBe(true);
  });

  it("rejects a query that omits the required table entirely", () => {
    const plan = basePlan({ groupBy: [], having: undefined, orderBy: undefined });
    const sql = "SELECT name, city FROM customers WHERE status = 'completed'";
    const v = check(plan, sql);
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /JOIN.*orders|orders.*JOIN/i.test(i))).toBe(true);
  });

  it("rejects a window function with the wrong partition column", () => {
    const plan = basePlan({
      groupBy: [],
      having: undefined,
      orderBy: undefined,
      windows: [
        {
          fn: "ROW_NUMBER",
          partitionBy: ["customers.city"],
          orderBy: "orders.amount DESC",
          alias: "rank"
        }
      ]
    });
    const sql =
      "SELECT customers.name, ROW_NUMBER() OVER (PARTITION BY customers.id ORDER BY orders.amount DESC) AS rank " +
      "FROM customers JOIN orders ON orders.customer_id = customers.id WHERE orders.status = 'completed'";
    const v = check(plan, sql);
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /PARTITION BY column 'city'/i.test(i))).toBe(true);
  });

  it("rejects a non-ranking window function when a ranking function is required", () => {
    const plan = basePlan({
      groupBy: [],
      having: undefined,
      orderBy: undefined,
      windows: [
        {
          fn: "ROW_NUMBER",
          partitionBy: ["customers.city"],
          orderBy: "orders.amount DESC",
          alias: "rank"
        }
      ]
    });
    const sql =
      "SELECT customers.name, SUM(orders.amount) OVER (PARTITION BY customers.city) AS running " +
      "FROM customers JOIN orders ON orders.customer_id = customers.id WHERE orders.status = 'completed'";
    const v = check(plan, sql);
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /window function/i.test(i))).toBe(true);
  });

  it("rejects missing HAVING when the plan requires it", () => {
    const plan = basePlan();
    const sql =
      "SELECT customers.city, SUM(orders.amount) AS total FROM customers JOIN orders ON orders.customer_id = customers.id " +
      "WHERE orders.status = 'completed' GROUP BY customers.city";
    const v = check(plan, sql);
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /HAVING/i.test(i))).toBe(true);
  });
});
