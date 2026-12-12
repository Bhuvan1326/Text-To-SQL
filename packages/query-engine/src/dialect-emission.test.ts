import {
  DIALECT_CAPABILITIES,
  setOpKeyword,
  setOpVersionNote,
  type DialectId
} from "@querypilot/shared";
import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { generateQuery } from "./query-generator.js";
import { sampleSchema } from "./test-fixtures.js";

const provider = new MockLLMProvider();
const APPROVED = new Set(["employees.salary", "employees.email"]);

const SQL_DIALECTS = ["sqlite", "postgresql", "mysql", "oracle", "mssql"] as const;

async function gen(question: string, dialect: DialectId) {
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

describe("dialect emission — pagination", () => {
  it("emits LIMIT for sqlite/postgresql/mysql top-N", async () => {
    for (const d of ["sqlite", "postgresql", "mysql"] as const) {
      const r = await gen("Show the top 5 employees by salary.", d);
      expect(r.status).toBe("success");
      expect(r.query).toContain("LIMIT 5");
      expect(r.query).not.toMatch(/\bTOP\b|\bFETCH\b/i);
    }
  });

  it("emits FETCH FIRST for oracle and TOP for mssql", async () => {
    const oracle = await gen("Show the top 5 employees by salary.", "oracle");
    expect(oracle.query).toContain("FETCH NEXT 5 ROWS ONLY");
    expect(oracle.query).not.toMatch(/\bLIMIT\b/i);

    const mssql = await gen("Show the top 5 employees by salary.", "mssql");
    expect(mssql.query).toMatch(/SELECT\s+TOP\s+5\b/i);
    expect(mssql.query).not.toMatch(/\bLIMIT\b|\bFETCH\b/i);
  });

  it("emits OFFSET/FETCH for oracle and mssql page queries, LIMIT/OFFSET elsewhere", async () => {
    const q = "Show employees on page 3.";
    for (const d of ["sqlite", "postgresql", "mysql"] as const) {
      const r = await gen(q, d);
      expect(r.query).toContain("LIMIT 10 OFFSET 20");
    }
    const oracle = await gen(q, "oracle");
    expect(oracle.query).toContain("OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY");
    expect(oracle.query).not.toMatch(/\bLIMIT\b/i);
    const mssql = await gen(q, "mssql");
    expect(mssql.query).toContain("OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY");
    expect(mssql.query).toContain("ORDER BY (SELECT NULL)");
    expect(mssql.query).not.toMatch(/\bLIMIT\b|\bTOP\b/i);
  });

  it("never emits LIMIT on oracle or mssql across feature shapes", async () => {
    const questions = [
      "Show employees in the Pune city.",
      "Show average salary by department.",
      "Show the running total of salary by hire date.",
      "Show distinct cities of employees."
    ];
    for (const q of questions) {
      for (const d of ["oracle", "mssql"] as const) {
        const r = await gen(q, d);
        if (r.status !== "success" || !r.query) continue;
        expect(r.query, `${d} emitted LIMIT for: ${q}`).not.toMatch(/\bLIMIT\b/i);
      }
    }
  });
});

describe("dialect emission — identifier quoting", () => {
  it("quotes identifiers per dialect", async () => {
    const q = "Show employees in the Pune city.";
    const pg = await gen(q, "postgresql");
    expect(pg.query).toContain('"city"');
    expect(pg.query).not.toContain("`");

    const mysql = await gen(q, "mysql");
    expect(mysql.query).toContain("`city`");
    expect(mysql.query).not.toContain('"');

    for (const d of ["sqlite", "oracle", "mssql"] as const) {
      const r = await gen(q, d);
      expect(r.query).not.toContain('"');
      expect(r.query).not.toContain("`");
    }
  });
});

describe("dialect emission — date handling", () => {
  it("emits dialect-specific current-date expressions", async () => {
    const cases: Array<[DialectId, RegExp]> = [
      ["sqlite", /date\('now'\)/],
      ["postgresql", /CURRENT_DATE/],
      ["mysql", /CURDATE\(\)/],
      ["oracle", /TRUNC\(SYSDATE\)/],
      ["mssql", /CAST\(GETDATE\(\) AS date\)/]
    ];
    for (const [d, re] of cases) {
      const r = await gen("Show employees hired today.", d);
      expect(r.status).toBe("success");
      expect(r.query).toMatch(re);
    }
  });

  it("emits DATE literals only on oracle", async () => {
    const q = "Show employees hired in 2020.";
    const oracle = await gen(q, "oracle");
    expect(oracle.query).toContain("DATE '2020-01-01'");
    expect(oracle.query).toContain("DATE '2020-12-31'");
    for (const d of ["sqlite", "postgresql", "mysql", "mssql"] as const) {
      const r = await gen(q, d);
      expect(r.query).not.toContain("DATE '");
      expect(r.query).toContain("'2020-01-01'");
    }
  });
});

describe("dialect emission — set operations", () => {
  const exceptQ = "Show employees in Pune EXCEPT employees in Mumbai.";

  it("maps EXCEPT to MINUS on oracle only", async () => {
    const oracle = await gen(exceptQ, "oracle");
    expect(oracle.status).toBe("success");
    expect(oracle.query).toMatch(/\bMINUS\b/i);
    expect(oracle.query).not.toMatch(/\bEXCEPT\b/i);

    for (const d of ["sqlite", "postgresql", "mysql", "mssql"] as const) {
      const r = await gen(exceptQ, d);
      expect(r.query).toMatch(/\bEXCEPT\b/i);
    }
  });

  it("keeps UNION/INTERSECT keywords unchanged on all SQL dialects", async () => {
    for (const [q, kw] of [
      ["Show employees in Pune UNION employees in Mumbai.", "UNION"],
      ["Show employees in Pune INTERSECT employees in Mumbai.", "INTERSECT"]
    ] as const) {
      for (const d of SQL_DIALECTS) {
        const r = await gen(q, d);
        expect(r.status).toBe("success");
        expect(r.query).toMatch(new RegExp(`\\b${kw}\\b`, "i"));
      }
    }
  });

  it("strips per-branch pagination tails inside set operations", async () => {
    for (const d of SQL_DIALECTS) {
      const r = await gen(exceptQ, d);
      expect(r.query).not.toMatch(/\bLIMIT\b|\bTOP\b|\bFETCH\b|\bOFFSET\b/i);
    }
  });

  it("warns about the MySQL >= 8.0.31 floor for INTERSECT/EXCEPT", async () => {
    const r = await gen(exceptQ, "mysql");
    expect(r.warnings.join(" ")).toMatch(/MySQL >= 8\.0\.31/);
    const r2 = await gen("Show employees in Pune UNION employees in Mumbai.", "mysql");
    expect(r2.warnings.join(" ")).not.toMatch(/8\.0\.31/);
  });
});

describe("dialect emission — windows and advanced features", () => {
  it("emits portable window ORDER BY on every SQL dialect", async () => {
    const q = "Show the running total of salary by hire date.";
    for (const d of SQL_DIALECTS) {
      const r = await gen(q, d);
      expect(r.status).toBe("success");
      expect(r.query).toContain("OVER (");
      expect(r.query).toContain("ROWS UNBOUNDED PRECEDING");
      expect(r.query).toContain("IS NULL");
    }
  });

  it("emits joins, grouping and HAVING consistently", async () => {
    const q = "Show average salary by department.";
    for (const d of SQL_DIALECTS) {
      const r = await gen(q, d);
      expect(r.status).toBe("success");
      expect(r.query).toMatch(/\bJOIN\b/i);
      expect(r.query).toMatch(/\bGROUP BY\b/i);
    }
  });
});

describe("dialect emission — mssql null ordering", () => {
  it("emits CASE WHEN for null-ordering keys instead of boolean expressions", async () => {
    // T-SQL has no boolean expression type: `ORDER BY (col IS NULL)` is a
    // syntax error. The null-key must be a CASE expression.
    for (const q of [
      "Show the top 5 employees by salary.",
      "Show the running total of salary by hire date."
    ]) {
      const r = await gen(q, "mssql");
      expect(r.status).toBe("success");
      expect(r.query).toMatch(/CASE WHEN \S+ IS NULL THEN 1 ELSE 0 END/);
      expect(r.query).not.toMatch(/ORDER BY \([^)]*IS NULL\)|, \([^)]*IS NULL\)/);
      expect(r.query).not.toMatch(/OVER \([^)]*\(\s*\w+ IS NULL\s*\)/);
    }
  });

  it("keeps the portable (expr IS NULL) form on dialects that support it", async () => {
    for (const d of ["sqlite", "postgresql", "mysql", "oracle"] as const) {
      const r = await gen("Show the top 5 employees by salary.", d);
      expect(r.status).toBe("success");
      expect(r.query).toContain("IS NULL");
      expect(r.query).not.toContain("CASE WHEN");
    }
  });
});

describe("dialect emission — mongodb", () => {
  it("emits find specs with sort/limit for top-N", async () => {
    const r = await gen("Show the top 5 employees by salary.", "mongodb");
    expect(r.status).toBe("success");
    const spec = JSON.parse(r.query!);
    expect(spec.operation).toBe("find");
    expect(spec.sort).toEqual({ salary: -1, id: 1 });
    expect(spec.limit).toBe(5);
    expect(r.query).not.toMatch(/\bSELECT\b|\bFROM\b/i);
  });

  it("emits aggregate pipelines for group and scalar-average questions", async () => {
    const group = await gen("Show average salary by department.", "mongodb");
    const gspec = JSON.parse(group.query!);
    expect(gspec.operation).toBe("aggregate");
    expect(gspec.pipeline.some((s: object) => "$group" in s)).toBe(true);

    const avg = await gen("What is the average salary of employees?", "mongodb");
    const aspec = JSON.parse(avg.query!);
    expect(aspec.operation).toBe("aggregate");
    const groupStage = aspec.pipeline.find((s: object) => "$group" in s);
    expect(groupStage.$group.avg_salary.$avg).toBe("$salary");
  });

  it("emits aggregate pipelines for distinct questions", async () => {
    const r = await gen("Show distinct cities of employees.", "mongodb");
    expect(r.status).toBe("success");
    const spec = JSON.parse(r.query!);
    expect(spec.operation).toBe("aggregate");
    const stages = spec.pipeline.map((s: object) => Object.keys(s)[0]);
    expect(stages).toContain("$group");
    expect(stages).toContain("$project");
    expect(r.semanticValidation?.passed).toBe(true);
  });

  it("warns instead of emitting SQL-only features", async () => {
    const r = await gen("Show the running total of salary by hire date.", "mongodb");
    expect(r.warnings.join(" ")).toMatch(/not supported/i);
  });
});

describe("dialect capabilities matrix", () => {
  it("covers every supported dialect", () => {
    for (const d of [
      "sqlite",
      "postgresql",
      "mysql",
      "oracle",
      "mssql",
      "mongodb"
    ] as DialectId[]) {
      expect(DIALECT_CAPABILITIES[d]).toBeDefined();
      expect(DIALECT_CAPABILITIES[d].dialect).toBe(d);
    }
  });

  it("setOpKeyword maps EXCEPT→MINUS only on oracle", () => {
    expect(setOpKeyword("EXCEPT", "oracle")).toBe("MINUS");
    for (const d of ["sqlite", "postgresql", "mysql", "mssql", "mongodb"] as const) {
      expect(setOpKeyword("EXCEPT", d)).toBe("EXCEPT");
      expect(setOpKeyword("UNION", d)).toBe("UNION");
      expect(setOpKeyword("INTERSECT", d)).toBe("INTERSECT");
    }
  });

  it("marks mongo as document-store with no SQL features", () => {
    const caps = DIALECT_CAPABILITIES.mongodb;
    expect(caps.queryLanguage).toBe("mongodb_pipeline");
    expect(caps.windowFunctions).toBe(false);
    expect(caps.setOps.union).toBe("unsupported");
    expect(caps.pagination).toBe("none");
  });

  it("version note only fires for versioned set ops", () => {
    expect(setOpVersionNote("EXCEPT", "mysql")).toMatch(/8\.0\.31/);
    expect(setOpVersionNote("EXCEPT", "sqlite")).toBeNull();
    expect(setOpVersionNote("UNION", "mysql")).toBeNull();
    expect(setOpVersionNote("EXCEPT", "oracle")).toBeNull();
  });
});
