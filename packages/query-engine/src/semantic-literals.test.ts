import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

import type { SchemaTable, SemanticIR } from "@text-to-sql/shared";
import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { generateQuery } from "./query-generator.js";
import { buildSchemaFreeIr, buildSemanticIr } from "./semantic-ir-builder.js";
import { validateSemanticCoverage } from "./semantic-validator.js";
import { sampleSchema } from "./test-fixtures.js";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as {
  DatabaseSync: new (path: string) => DatabaseSyncType;
};

const provider = new MockLLMProvider();

const approved = new Set(["employees.salary", "employees.email"]);

/** employees table with age + salary + city for multi-comparison tests. */
const ageSalarySchema: SchemaTable[] = [
  {
    name: "employees",
    columns: [
      { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
      { name: "name", type: "TEXT", nullable: true, primaryKey: false, sensitive: false },
      { name: "age", type: "INTEGER", nullable: true, primaryKey: false, sensitive: false },
      { name: "salary", type: "NUMERIC", nullable: true, primaryKey: false, sensitive: true },
      { name: "city", type: "TEXT", nullable: true, primaryKey: false, sensitive: false },
      { name: "email", type: "TEXT", nullable: true, primaryKey: false, sensitive: true }
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 50,
    isView: false
  }
];

function irFilters(ir: SemanticIR | null) {
  return (ir?.filters ?? []).map((f) => ({ column: f.column, op: f.op, value: f.value }));
}

/* ------------------------------------------------------------------ */
/* Level 1 — SemanticIR correctness                                     */
/* ------------------------------------------------------------------ */

describe("semantic literals — SemanticIR (schema-provided)", () => {
  const flagship =
    "Show me all employees whose salary is greater than ₹50,000, sorted from highest to lowest salary.";

  it("parses ₹50,000 followed by a clause comma as 50000, not 50", () => {
    const { ir, groundingFailed } = buildSemanticIr(flagship, sampleSchema, "sqlite");
    expect(groundingFailed).toBe(false);
    expect(irFilters(ir)).toContainEqual({ column: "salary", op: ">", value: "50000" });
    expect(irFilters(ir).some((f) => f.value === "50")).toBe(false);
  });

  it("never turns sort language into a phantom filter", () => {
    const { ir } = buildSemanticIr(flagship, sampleSchema, "sqlite");
    expect(irFilters(ir).some((f) => /highest|lowest|sort/i.test(f.value))).toBe(false);
    expect(irFilters(ir).some((f) => f.column === "city")).toBe(false);
    expect(ir.orderBy?.some((o) => /salary/i.test(o.expr) && o.direction === "desc")).toBe(true);
  });

  it("binds multiple comparisons to their own columns (age first)", () => {
    const { ir, groundingFailed } = buildSemanticIr(
      "Show employees with age more than 30 and salary above 50000.",
      ageSalarySchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(false);
    expect(irFilters(ir)).toContainEqual({ column: "age", op: ">", value: "30" });
    expect(irFilters(ir)).toContainEqual({ column: "salary", op: ">", value: "50000" });
  });

  it("binds multiple comparisons to their own columns (salary first)", () => {
    const { ir, groundingFailed } = buildSemanticIr(
      "Show employees with salary above 50000 and age more than 30.",
      ageSalarySchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(false);
    expect(irFilters(ir)).toContainEqual({ column: "salary", op: ">", value: "50000" });
    expect(irFilters(ir)).toContainEqual({ column: "age", op: ">", value: "30" });
  });

  it("supports 'exceeds' and 'higher than' comparison phrases", () => {
    for (const q of [
      "Show employees whose salary exceeds ₹50,000.",
      "Show employees whose salary is higher than ₹50,000."
    ]) {
      const { ir, groundingFailed } = buildSemanticIr(q, sampleSchema, "sqlite");
      expect(groundingFailed).toBe(false);
      expect(irFilters(ir)).toContainEqual({ column: "salary", op: ">", value: "50000" });
    }
  });

  it("parses Indian lakh grouping (₹5,00,000 → 500000)", () => {
    const { ir } = buildSemanticIr(
      "Show orders with amount greater than ₹5,00,000.",
      sampleSchema,
      "sqlite"
    );
    expect(irFilters(ir)).toContainEqual({ column: "amount", op: ">", value: "500000" });
  });

  it.each([
    ["50 thousand", "50000"],
    ["50 lakh", "5000000"],
    // 50 crore = 50 × 10^7 = 500,000,000 (the phase spec's 50000000 is 5 crore).
    ["50 crore", "500000000"],
    ["2 million", "2000000"],
    ["1 billion", "1000000000"]
  ])("applies scale word '%s' → %s", (phrase, expected) => {
    const { ir, groundingFailed } = buildSemanticIr(
      `Show employees with salary above ${phrase}.`,
      sampleSchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(false);
    expect(irFilters(ir)).toContainEqual({ column: "salary", op: ">", value: expected });
  });

  it("clarifies instead of truncating ambiguous digit grouping", () => {
    const { groundingFailed, groundingIssue } = buildSemanticIr(
      "Show employees with salary above ₹1,234,56.",
      sampleSchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(true);
    expect(groundingIssue).toMatch(/number|grouping/i);
  });

  it("clarifies OR-joined conditions instead of converting to AND", () => {
    const { groundingFailed } = buildSemanticIr(
      "Show employees with age more than 30 or salary above 50000.",
      ageSalarySchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(true);
  });

  it("preserves legitimate location filters", () => {
    const { ir } = buildSemanticIr("Show employees in Pune.", sampleSchema, "sqlite");
    expect(irFilters(ir)).toContainEqual({
      column: "city",
      op: "=",
      value: "'Pune'"
    });
  });
});

describe("semantic literals — SemanticIR (schema-free)", () => {
  it("parses ₹50,000 with trailing clause comma as 50000", () => {
    const { ir, clarificationQuestion } = buildSchemaFreeIr(
      "Show me all employees whose salary is greater than ₹50,000, sorted from highest to lowest salary."
    );
    expect(clarificationQuestion).toBeNull();
    expect(irFilters(ir)).toContainEqual({
      column: "salary",
      op: ">",
      value: "50000"
    });
  });

  it("never emits city='highest' from sort language", () => {
    const { ir } = buildSchemaFreeIr(
      "Show employees with salary above 50000, sorted from highest to lowest salary."
    );
    expect(irFilters(ir).some((f) => /highest|lowest/i.test(f.value))).toBe(false);
    expect(irFilters(ir).some((f) => f.column === "city")).toBe(false);
  });

  it("binds multiple comparisons per column without a schema", () => {
    const { ir } = buildSchemaFreeIr(
      "Show employees with age more than 30 and salary above 50000."
    );
    expect(irFilters(ir)).toContainEqual({ column: "age", op: ">", value: "30" });
    expect(irFilters(ir)).toContainEqual({ column: "salary", op: ">", value: "50000" });
  });

  it("still extracts real location filters", () => {
    const { ir } = buildSchemaFreeIr("Show employees in Pune.");
    expect(irFilters(ir)).toContainEqual({ column: "city", op: "=", value: "'Pune'" });
  });

  it("finds a later real location after a rejected sort word", () => {
    const { ir } = buildSchemaFreeIr(
      "Show employees sorted from highest to lowest salary, based in Pune."
    );
    expect(irFilters(ir)).toContainEqual({ column: "city", op: "=", value: "'Pune'" });
  });
});

/* ------------------------------------------------------------------ */
/* Level 2 — generated query correctness (mock provider, all dialects) */
/* ------------------------------------------------------------------ */

const DIALECTS = ["sqlite", "postgresql", "mysql", "oracle", "mssql", "mongodb"] as const;

async function gen(question: string, dialect: (typeof DIALECTS)[number], schema: unknown[] | null) {
  const out = await generateQuery({
    question,
    inputLanguage: "en",
    outputLanguage: "en",
    dialect,
    schema: (schema ?? []) as never,
    provider,
    approvedSensitiveColumns: approved
  } as never);
  return out.result;
}

describe("semantic literals — generated SQL (all dialects)", () => {
  const flagship =
    "Show me all employees whose salary is greater than ₹50,000, sorted from highest to lowest salary.";

  it.each(DIALECTS)("schema-provided %s: salary > 50000, no phantom filter", async (dialect) => {
    const res = await gen(flagship, dialect, sampleSchema);
    expect(res.status).toBe("success");
    const q = res.query!;
    if (dialect === "mongodb") {
      const spec = JSON.parse(q);
      const text = JSON.stringify(spec);
      expect(text).toContain("$gt");
      expect(text).toContain("50000");
      expect(text).not.toContain("highest");
      expect(text).not.toContain('"city"');
    } else {
      expect(q).toMatch(/salary[^\n]*>\s*50000/i);
      expect(q).not.toMatch(/>\s*50\b(?!\d)/);
      expect(q).not.toMatch(/city\s*=\s*'highest'/i);
      expect(q).toMatch(/ORDER BY[\s\S]*DESC/i);
    }
  });

  it.each(DIALECTS)("schema-free %s: salary > 50000, no phantom filter", async (dialect) => {
    const res = await gen(flagship, dialect, null);
    expect(res.status).toBe("success");
    const q = res.query!;
    if (dialect === "mongodb") {
      const text = JSON.stringify(JSON.parse(q));
      expect(text).toContain("$gt");
      expect(text).toContain("50000");
      expect(text).not.toContain("highest");
    } else {
      expect(q).toMatch(/salary[^\n]*>\s*50000/i);
      expect(q).not.toMatch(/city\s*=\s*'highest'/i);
    }
  });

  it("schema-provided: multi-comparison emits both conditions", async () => {
    const res = await gen(
      "Show employees with age more than 30 and salary above 50000.",
      "sqlite",
      ageSalarySchema
    );
    expect(res.status).toBe("success");
    expect(res.query).toMatch(/age[^\n]*>\s*30/i);
    expect(res.query).toMatch(/salary[^\n]*>\s*50000/i);
  });

  it("schema-free: multi-comparison emits both conditions", async () => {
    const res = await gen(
      "Show employees with age more than 30 and salary above 50000.",
      "sqlite",
      null
    );
    expect(res.status).toBe("success");
    expect(res.query).toMatch(/age[^\n]*>\s*30/i);
    expect(res.query).toMatch(/salary[^\n]*>\s*50000/i);
  });

  it("schema-free: 'employees in Pune' keeps the real location filter", async () => {
    const res = await gen("Show employees in Pune.", "sqlite", null);
    expect(res.status).toBe("success");
    expect(res.query).toMatch(/city\s*=\s*'Pune'/i);
  });
});

/* ------------------------------------------------------------------ */
/* Level 3 — semantic validator fidelity                               */
/* ------------------------------------------------------------------ */

describe("semantic literals — validator fidelity", () => {
  const question = "Show employees earning more than 50000.";
  const plan = buildSemanticIr(question, sampleSchema, "sqlite").ir;

  it("rejects a truncated numeric threshold", () => {
    const v = validateSemanticCoverage(
      plan,
      "SELECT * FROM employees WHERE salary > 50",
      "sqlite",
      "sql",
      question,
      sampleSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /50000|threshold|value/i.test(i))).toBe(true);
  });

  it("rejects a phantom filter derived from sorting language", () => {
    const v = validateSemanticCoverage(
      plan,
      "SELECT * FROM employees WHERE salary > 50000 AND city = 'highest' ORDER BY salary DESC",
      "sqlite",
      "sql",
      "Show employees with salary above 50000, sorted from highest to lowest.",
      sampleSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /sorting|ranking|highest/i.test(i))).toBe(true);
  });

  it("rejects an ungrounded filter value", () => {
    const v = validateSemanticCoverage(
      plan,
      "SELECT * FROM employees WHERE salary > 50000 AND city = 'Mumbai'",
      "sqlite",
      "sql",
      "Show employees in Pune with salary above 50000.",
      sampleSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.some((i) => /Mumbai|does not appear/i.test(i))).toBe(true);
  });

  it("accepts a correct query", () => {
    const v = validateSemanticCoverage(
      plan,
      "SELECT * FROM employees WHERE salary > 50000",
      "sqlite",
      "sql",
      question,
      sampleSchema
    );
    expect(v.passed).toBe(true);
  });

  it("rejects wrong MongoDB thresholds", () => {
    const mongoPlan = buildSchemaFreeIr("Show employees whose salary is greater than ₹50,000.").ir;
    const bad = JSON.stringify({
      operation: "find",
      filter: { salary: { $gt: 50 } },
      limit: 1000
    });
    const good = JSON.stringify({
      operation: "find",
      filter: { salary: { $gt: 50000 } },
      limit: 1000
    });
    const q = "Show employees whose salary is greater than ₹50,000.";
    expect(
      validateSemanticCoverage(mongoPlan, bad, "mongodb", "mongodb_pipeline", q, []).passed
    ).toBe(false);
    expect(
      validateSemanticCoverage(mongoPlan, good, "mongodb", "mongodb_pipeline", q, []).passed
    ).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Execution-level — seeded sqlite proves wrong thresholds change      */
/* the result set                                                     */
/* ------------------------------------------------------------------ */

describe("semantic literals — execution correctness", () => {
  function seedEmployees(): DatabaseSyncType {
    const db = new DatabaseSync(":memory:");
    db.exec(
      "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT, department_id INTEGER, salary NUMERIC, hire_date TEXT, city TEXT, email TEXT)"
    );
    const insert = db.prepare("INSERT INTO employees VALUES (?, ?, ?, ?, ?, ?, ?)");
    insert.run(1, "A", 1, 40000, "2020-01-01", "Pune", "a@x.com");
    insert.run(2, "B", 2, 60000, "2021-01-01", "Mumbai", "b@x.com");
    insert.run(3, "C", 1, 75000, "2022-01-01", "Pune", "c@x.com");
    return db;
  }

  it("generated SQL returns only rows above the real threshold", async () => {
    const res = await gen(
      "Show employees whose salary is greater than ₹50,000.",
      "sqlite",
      sampleSchema
    );
    expect(res.status).toBe("success");
    const db = seedEmployees();
    const rows = db.prepare(res.query!).all() as Array<{ salary: number }>;
    expect(rows.length).toBe(2);
    expect(rows.every((r) => r.salary > 50000)).toBe(true);
    // A truncated `salary > 50` would wrongly include the 40000 row.
    expect(rows.some((r) => r.salary === 40000)).toBe(false);
    db.close();
  });

  it("generated SQL does not filter on city='highest'", async () => {
    const res = await gen(
      "Show me all employees whose salary is greater than ₹50,000, sorted from highest to lowest salary.",
      "sqlite",
      null
    );
    expect(res.status).toBe("success");
    expect(res.query).not.toMatch(/city\s*=\s*'highest'/i);
    const db = seedEmployees();
    const rows = db.prepare(res.query!).all() as Array<{ salary: number }>;
    expect(rows.length).toBe(2);
    expect(rows[0]!.salary).toBe(75000); // sorted DESC
    db.close();
  });
});
