import type { DialectId } from "@querypilot/shared";
import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { generateQuery } from "./query-generator.js";
import { sampleSchema } from "./test-fixtures.js";

const provider = new MockLLMProvider();
const APPROVED = new Set(["employees.salary", "employees.email"]);

async function gen(question: string, dialect: DialectId = "sqlite") {
  const { result } = await generateQuery({
    question,
    inputLanguage: "en",
    outputLanguage: "en",
    dialect,
    schema: sampleSchema,
    provider,
    approvedSensitiveColumns: APPROVED
  });
  return result;
}

describe("advanced — ranked_rows CTE (top-N per group)", () => {
  it("emits WITH ... ROW_NUMBER ... rn <= N", async () => {
    const r = await gen("Show the top 2 employees per department by salary.");
    expect(r.status).toBe("success");
    expect(r.query).toMatch(/WITH\s+ranked\s+AS\s*\(/i);
    expect(r.query).toMatch(/ROW_NUMBER\(\)\s+OVER\s*\(\s*PARTITION BY department_id/i);
    expect(r.query).toMatch(/ORDER BY[\s\S]*salary DESC/i);
    expect(r.query).toMatch(/FROM ranked WHERE rn <= 2/i);
    expect(r.semanticValidation?.passed).toBe(true);
  });

  it("applies the cap per partition, not globally (no LIMIT leak)", async () => {
    const r = await gen("Show the top 2 employees per department by salary.");
    expect(r.query).not.toMatch(/\bLIMIT\s+2\b/i);
  });

  it("supports first/last per group via rn = 1", async () => {
    const first = await gen(
      "Show the first salary record for each department ordered by hire date."
    );
    expect(first.query).toMatch(/WITH\s+ranked\s+AS\s*\(/i);
    expect(first.query).toMatch(/rn = 1/i);

    const last = await gen(
      "Show the latest salary record for each department ordered by hire date."
    );
    expect(last.query).toMatch(/rn = 1/i);
    expect(last.query).toMatch(/salary DESC|hire_date DESC/i);
  });

  it("emits CTE syntax on every SQL dialect", async () => {
    for (const d of ["postgresql", "mysql", "oracle", "mssql"] as const) {
      const r = await gen("Show the top 2 employees per department by salary.", d);
      expect(r.status).toBe("success");
      expect(r.query).toMatch(/WITH\s+["'`]??ranked["'`]?\s+AS\s*\(/i);
      expect(r.query).toMatch(/["'`]?rn["'`]?\s*<=\s*2/i);
      expect(r.semanticValidation?.passed).toBe(true);
    }
  });
});

describe("advanced — group_lookup CTE (compare to per-group aggregate)", () => {
  it("emits WITH dept_avg AS (GROUP BY) + JOIN + comparison", async () => {
    const r = await gen("Show employees earning more than their department's average salary.");
    expect(r.status).toBe("success");
    expect(r.query).toMatch(/WITH\s+department_avg\s+AS\s*\(/i);
    expect(r.query).toMatch(
      /AVG\(salary\)\s+AS\s+avg_salary\s+FROM employees GROUP BY department_id/i
    );
    expect(r.query).toMatch(
      /JOIN department_avg ON employees\.department_id = department_avg\.department_id/i
    );
    expect(r.query).toMatch(/employees\.salary > department_avg\.avg_salary/i);
    expect(r.semanticValidation?.passed).toBe(true);
  });

  it("uses < for below-average comparisons", async () => {
    const r = await gen("Show employees earning below their department's average salary.");
    expect(r.query).toMatch(/employees\.salary < department_avg\.avg_salary/i);
  });

  it("supports the avg-first phrasing", async () => {
    const r = await gen("Show employees with salary above the average salary for each department.");
    expect(r.query).toMatch(/WITH\s+\w+_avg\s+AS\s*\(/i);
    expect(r.query).toMatch(/AVG\(salary\)/i);
  });
});

describe("advanced — analytical columns", () => {
  it("pct_of_total emits share-of-grand-total expression", async () => {
    const r = await gen("Show each employee's salary as a percentage of total salary.");
    expect(r.status).toBe("success");
    expect(r.query).toMatch(
      /salary \* 100\.0 \/ NULLIF\(SUM\(salary\) OVER \(\), 0\) AS pct_of_total/i
    );
    // Must NOT contain a stray bare aggregate — that would collapse rows.
    expect(r.query).not.toMatch(/SELECT\s+SUM\(salary\)\s+AS/i);
    expect(r.semanticValidation?.passed).toBe(true);
  });

  it("diff_prev emits column - LAG(column) and drops the bare LAG window", async () => {
    const r = await gen("Show the change in salary from the previous hire date ordered record.");
    expect(r.status).toBe("success");
    expect(r.query).toMatch(/salary - LAG\(salary\) OVER \(ORDER BY[\s\S]*hire_date/i);
    expect(r.query).toMatch(/AS change_from_prev/i);
    expect(r.query).not.toMatch(/LAG\(salary\) OVER[\s\S]*AS lag_value/i);
    expect(r.semanticValidation?.passed).toBe(true);
  });

  it("month-over-month phrasing also yields diff_prev", async () => {
    const r = await gen("Show the month over month change in salary ordered by hire date.");
    expect(r.query).toMatch(/change_from_prev/i);
  });
});

describe("advanced — extended window functions", () => {
  it("sliding frame: last N rows emits ROWS BETWEEN", async () => {
    const r = await gen(
      "Show the moving average of salary over the last 3 rows ordered by hire date."
    );
    expect(r.status).toBe("success");
    expect(r.query).toMatch(/AVG\(salary\) OVER[\s\S]*ROWS BETWEEN 2 PRECEDING AND CURRENT ROW/i);
    expect(r.semanticValidation?.passed).toBe(true);
  });

  it("NTILE emits bucket count", async () => {
    const r = await gen("Split employees into 4 quartiles by salary.");
    expect(r.status).toBe("success");
    expect(r.query).toMatch(/NTILE\(4\) OVER \(ORDER BY[\s\S]*salary/i);
    expect(r.query).toMatch(/AS bucket/i);
  });

  it("deciles map to NTILE(10)", async () => {
    const r = await gen("Divide employees into deciles by salary.");
    expect(r.query).toMatch(/NTILE\(10\)/i);
  });

  it("percentile rank emits PERCENT_RANK", async () => {
    const r = await gen("Show the percentile rank of employees by salary.");
    expect(r.status).toBe("success");
    expect(r.query).toMatch(/PERCENT_RANK\(\) OVER/i);
  });

  it("first+last pair emits both FIRST_VALUE and LAST_VALUE", async () => {
    const r = await gen(
      "Show the first and last salary record for each department ordered by hire date."
    );
    expect(r.status).toBe("success");
    expect(r.query).toMatch(/FIRST_VALUE\([\w.]*salary\) OVER[\s\S]*PARTITION BY/i);
    expect(r.query).toMatch(/LAST_VALUE\([\w.]*salary\) OVER[\s\S]*UNBOUNDED FOLLOWING/i);
  });
});

describe("advanced — mongo degradation", () => {
  it("warns and simplifies CTE questions to a plain find", async () => {
    const r = await gen("Show the top 2 employees per department by salary.", "mongodb");
    expect(r.status).toBe("success");
    const spec = JSON.parse(r.query!);
    expect(spec.operation).toBe("find");
    expect(r.warnings.join(" ")).toMatch(/not supported for MongoDB/i);
  });

  it("warns on analytical expressions", async () => {
    const r = await gen("Show each employee's salary as a percentage of total salary.", "mongodb");
    expect(r.warnings.join(" ")).toMatch(/not supported|simplified/i);
  });
});
