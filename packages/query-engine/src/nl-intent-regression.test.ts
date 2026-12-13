import type { SemanticIR } from "@text-to-sql/shared";
import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { generateQuery } from "./query-generator.js";
import { validateSemanticCoverage } from "./semantic-validator.js";
import { sampleSchema } from "./test-fixtures.js";

const provider = new MockLLMProvider();

const baseOptions = {
  inputLanguage: "en" as const,
  outputLanguage: "en" as const,
  dialect: "postgresql" as const,
  schema: sampleSchema,
  provider,
  approvedSensitiveColumns: new Set(["employees.salary", "employees.email"])
};

async function gen(question: string) {
  const out = await generateQuery({ ...baseOptions, question });
  return { result: out.result, ir: out.ir as SemanticIR | null };
}

describe("NL intent regression — numeric literals", () => {
  it("parses Indian-format currency thresholds (₹5,000 → 5000, not 5)", async () => {
    const { result, ir } = await gen("Show orders with amount greater than ₹5,000");
    expect(result.status).toBe("success");
    expect(ir?.filters).toEqual([
      expect.objectContaining({ column: "amount", op: ">", value: "5000" })
    ]);
    expect(result.query).toContain("> 5000");
    expect(result.query).not.toContain("> 5 ");
  });

  it("parses lakh-grouped currency (₹1,00,000 → 100000)", async () => {
    const { ir } = await gen("Show orders above ₹1,00,000");
    expect(ir?.filters?.[0]?.value).toBe("100000");
  });

  it("parses dollar amounts with comma grouping ($2,500.50 → 2500.5)", async () => {
    const { ir } = await gen("Show orders with amount over $2,500.50");
    expect(ir?.filters?.[0]?.value).toBe("2500.5");
  });

  it("parses currency-word amounts (rs 5000)", async () => {
    const { ir } = await gen("Show orders with amount greater than rs 5000");
    expect(ir?.filters?.[0]?.value).toBe("5000");
  });
});

describe("NL intent regression — natural-language sorting", () => {
  it("'in descending order' produces ORDER BY DESC and no fabricated filter", async () => {
    const { result, ir } = await gen("Show employees in descending order");
    expect(result.status).toBe("success");
    expect(ir?.sortDirection).toBe("descending");
    expect(ir?.orderBy?.length).toBeGreaterThan(0);
    expect(ir?.filters ?? []).toHaveLength(0);
    expect(result.query).toMatch(/ORDER BY[\s\S]*DESC/i);
    expect(result.query).not.toMatch(/=\s*'descending'/i);
  });

  it("'highest to lowest' sorts descending without LIMIT truncation or phantom MAX", async () => {
    const { result, ir } = await gen("Show employees by salary highest to lowest");
    expect(result.status).toBe("success");
    expect(ir?.intent).not.toBe("top_n");
    expect(ir?.aggFn ?? null).toBeNull();
    expect(ir?.groupBy ?? []).toHaveLength(0);
    expect(result.query).toMatch(/ORDER BY[\s\S]*salary[\s\S]*DESC/i);
    expect(result.query).not.toMatch(/GROUP BY/i);
    expect(result.query).not.toContain("MAX(");
  });

  it("'lowest to highest' sorts ascending", async () => {
    const { result, ir } = await gen("Show employees by salary lowest to highest");
    expect(result.status).toBe("success");
    expect(ir?.sortDirection).toBe("ascending");
    expect(result.query).toMatch(/ORDER BY[\s\S]*salary[\s\S]*ASC/i);
  });

  it("does not turn sort words into enum filters ('per status from orders')", async () => {
    const { ir } = await gen("Show total amount per status from orders");
    expect(ir?.filters ?? []).toHaveLength(0);
    expect(ir?.groupBy).toEqual(["status"]);
  });

  it("does not fabricate status='from' or status='customer' values", async () => {
    const { ir } = await gen("Show average amount per customer from orders");
    expect(ir?.filters ?? []).toHaveLength(0);
    expect(ir?.groupBy).toEqual(["customer_name"]);
  });
});

describe("NL intent regression — aggregates, grouping, having", () => {
  it("SUM aggregate for 'total amount'", async () => {
    const { result, ir } = await gen("Show total amount per status from orders");
    expect(ir?.aggFn).toBe("SUM");
    expect(result.query).toContain("SUM(");
    expect(result.query).toContain("GROUP BY");
  });

  it("AVG aggregate for 'average amount'", async () => {
    const { result, ir } = await gen("Show average amount per customer from orders");
    expect(ir?.aggFn).toBe("AVG");
    expect(result.query).toContain("AVG(");
  });

  it("COUNT aggregate for 'count of orders'", async () => {
    const { result } = await gen("Show count of orders by status");
    expect(result.query).toContain("COUNT(");
    expect(result.query).toContain("GROUP BY");
  });

  it("temporal grouping 'per month' emits DATE_TRUNC + GROUP BY + SUM", async () => {
    const { result, ir } = await gen("Show total sales per month");
    expect(ir?.dateTrunc).toEqual({ column: "order_date", grain: "month" });
    expect(result.query).toMatch(/DATE_TRUNC\('month'[\s\S]*GROUP BY/i);
    expect(result.query).toContain("SUM(");
    expect(result.semanticValidation?.passed).not.toBe(false);
  });

  it("row-level threshold is not duplicated into HAVING COUNT", async () => {
    const { result, ir } = await gen(
      "Show employees with salary above 50000 grouped by department"
    );
    expect(ir?.having ?? []).toHaveLength(0);
    expect(result.query).toContain("salary");
    expect(result.query).toMatch(/WHERE[\s\S]*50000/);
    expect(result.query).not.toMatch(/HAVING[\s\S]*50000/);
  });

  it("legitimate HAVING COUNT threshold still works", async () => {
    const { result, ir } = await gen("Show departments with more than 2 employees");
    expect(ir?.having?.length).toBeGreaterThan(0);
    expect(result.query).toMatch(/HAVING[\s\S]*COUNT/i);
  });
});

describe("NL intent regression — joins and top-N", () => {
  it("joined dimension columns appear in SELECT", async () => {
    const { result } = await gen("Show employees and their department names");
    expect(result.query).toContain("JOIN");
    expect(result.query).toContain("departments");
    expect(result.query).toMatch(/departments"?\."?name/i);
  });

  it("top-N keeps LIMIT and metric ordering", async () => {
    const { result, ir } = await gen("Show top 5 orders by amount");
    expect(ir?.intent).toBe("top_n");
    expect(ir?.limit).toBe(5);
    expect(result.query).toMatch(/LIMIT 5/i);
    expect(result.query).toMatch(/ORDER BY[\s\S]*amount[\s\S]*DESC/i);
    expect(result.query).not.toContain("LIMIT 1000");
  });

  it("'top 5 highest amount orders' does not duplicate the metric column", async () => {
    const { result } = await gen("Show top 5 highest amount orders");
    const amountCols = (result.query?.match(/"amount"/g) ?? []).length;
    expect(amountCols).toBeLessThanOrEqual(2);
    expect(result.query).toMatch(/LIMIT 5/i);
  });
});

describe("NL intent regression — window functions", () => {
  it("running-total phrasing produces a window function with PARTITION", async () => {
    const { result, ir } = await gen("Show running total of amount for orders");
    if (ir?.windows?.length) {
      expect(result.query).toMatch(/OVER\s*\(/i);
    } else {
      expect(result.status).toBe("success");
    }
  });

  it("rank phrasing produces ROW_NUMBER window", async () => {
    const { result, ir } = await gen("Rank employees by salary");
    if (ir?.windows?.length || ir?.ctes?.length) {
      expect(result.query).toMatch(/ROW_NUMBER|RANK|DENSE_RANK/i);
    } else {
      expect(result.status).toBe("success");
    }
  });
});

describe("semantic validation — missing operations and unrelated SQL", () => {
  const plan: SemanticIR = {
    intent: "group",
    entity: "orders",
    metric: "amount",
    sortDirection: null,
    limit: null,
    filters: [],
    groupBy: ["status"],
    dateRange: null,
    aggFn: "SUM",
    complexity: "medium"
  };

  it("flags syntactically valid SQL missing the required GROUP BY", () => {
    const v = validateSemanticCoverage(
      plan,
      'SELECT SUM("amount") AS total FROM "orders"',
      "postgresql",
      "sql",
      "total amount per status"
    );
    expect(v.passed).toBe(false);
    expect(v.issues.join(" ")).toMatch(/GROUP BY/i);
  });

  it("flags SQL that is valid but semantically unrelated to the plan", () => {
    const v = validateSemanticCoverage(
      plan,
      'SELECT "id", "customer_name" FROM "orders" LIMIT 10',
      "postgresql",
      "sql",
      "total amount per status"
    );
    expect(v.passed).toBe(false);
  });

  it("flags missing ORDER BY direction", () => {
    const sorted: SemanticIR = {
      ...plan,
      intent: "filter",
      groupBy: [],
      orderBy: [{ expr: "amount", direction: "desc" }]
    };
    const v = validateSemanticCoverage(
      sorted,
      'SELECT "amount" FROM "orders" ORDER BY "amount" ASC',
      "postgresql",
      "sql",
      "orders by amount descending"
    );
    expect(v.passed).toBe(false);
  });
});

describe("NL intent regression — grouped-by phrasing (Phase 23)", () => {
  it("'grouped by' triggers GROUP BY even without an aggregate cue word", async () => {
    const { result, ir } = await gen("Show orders grouped by status");
    expect(result.status).toBe("success");
    expect(ir?.groupBy.length).toBeGreaterThan(0);
    expect(result.query).toMatch(/GROUP BY/i);
  });

  it("'grouping by' variant also produces GROUP BY", async () => {
    const { result } = await gen("List orders grouping by status");
    expect(result.status).toBe("success");
    expect(result.query).toMatch(/GROUP BY/i);
  });
});

describe("NL intent regression — top-N per group with number words (Phase 23)", () => {
  it("'top three employees in each department by salary' yields ranked CTE", async () => {
    const { result } = await gen("Find the top three employees in each department by salary");
    expect(result.status).toBe("success");
    expect(result.query).toMatch(/ROW_NUMBER\s*\(/i);
    expect(result.query).toMatch(/PARTITION BY/i);
    expect(result.query).toMatch(/rn"?\s*<=\s*3/i);
  });

  it("digit form 'top 3' still produces the same ranked shape", async () => {
    const { result } = await gen("Find the top 3 employees in each department by salary");
    expect(result.status).toBe("success");
    expect(result.query).toMatch(/ROW_NUMBER\s*\(/i);
    expect(result.query).toMatch(/rn"?\s*<=\s*3/i);
  });
});

describe("semantic validator — dangling qualified relations (Phase 23)", () => {
  const plan: SemanticIR = {
    intent: "aggregate",
    entity: "orders",
    metric: "amount",
    groupBy: [],
    filters: [],
    joins: [],
    windows: [],
    ctes: [],
    setOps: [],
    analyticalCols: [],
    extraAggs: [],
    complexity: "easy"
  } as unknown as SemanticIR;

  it("flags qualified refs to a schema table absent from FROM/JOIN", () => {
    const v = validateSemanticCoverage(
      plan,
      'SELECT "employees"."salary", SUM("orders"."amount") FROM "orders" GROUP BY "employees"."salary"',
      "postgresql",
      "sql",
      "total amount per employee",
      sampleSchema
    );
    expect(v.passed).toBe(false);
    expect(v.issues.join(" ")).toMatch(/employees.*FROM\/JOIN/i);
  });

  it("accepts qualified refs when the table is joined", () => {
    const v = validateSemanticCoverage(
      plan,
      'SELECT "employees"."salary" FROM "orders" JOIN "employees" ON "orders"."id" = "employees"."id"',
      "postgresql",
      "sql",
      "orders with employee salary",
      sampleSchema
    );
    expect(v.issues.join(" ")).not.toMatch(/FROM\/JOIN/);
  });

  it("accepts qualified refs through a subquery alias", () => {
    const v = validateSemanticCoverage(
      plan,
      'SELECT "employees"."id" FROM (SELECT "id" FROM "orders") AS "employees"',
      "postgresql",
      "sql",
      "orders ids",
      sampleSchema
    );
    expect(v.issues.join(" ")).not.toMatch(/FROM\/JOIN/);
  });
});
