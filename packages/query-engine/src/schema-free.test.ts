import type { DialectId } from "@querypilot/shared";
import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { generateQuery } from "./query-generator.js";

const mock = new MockLLMProvider();

const SQL_DIALECTS: DialectId[] = ["postgresql", "mysql", "oracle", "mssql", "sqlite"];

const baseOptions = {
  inputLanguage: "en" as const,
  outputLanguage: "en" as const,
  schema: [] as const,
  provider: mock
};

describe("generateQuery — schema-free generation", () => {
  it("generates a query with no schema for every SQL dialect", async () => {
    for (const dialect of SQL_DIALECTS) {
      const { result } = await generateQuery({
        ...baseOptions,
        dialect,
        question: "Show employees whose salary is less than 100000."
      });
      expect(result.status).toBe("success");
      expect(result.query).toBeTruthy();
      expect(result.schemaContext).toBe("none");
      expect(result.queryLanguage).toBe("sql");
      expect(result.query).toContain("employees");
      expect(result.query).toContain("salary");
      expect(result.inferredIdentifiers).toContain("employees");
      expect(result.warnings.join(" ")).toMatch(/No schema provided/i);
      expect(result.warnings.join(" ")).toMatch(/sensitive-column classification is unavailable/i);
    }
  });

  it("emits string literals safely and keeps Oracle unquoted", async () => {
    const { result: pg } = await generateQuery({
      ...baseOptions,
      dialect: "postgresql",
      question: "Show employees in Pune."
    });
    expect(pg.query).toContain("city = 'Pune'");

    const { result: oracle } = await generateQuery({
      ...baseOptions,
      dialect: "oracle",
      question: "Show employees in Pune."
    });
    expect(oracle.query).not.toContain('"');
    expect(oracle.query).toContain("city = 'Pune'");
  });

  it("generates a MongoDB find spec without a schema", async () => {
    const { result } = await generateQuery({
      ...baseOptions,
      dialect: "mongodb",
      question: "Find employees working in Pune."
    });
    expect(result.status).toBe("success");
    expect(result.queryLanguage).toBe("mongodb_pipeline");
    const spec = JSON.parse(result.query!);
    expect(spec.operation).toBe("find");
    expect(spec.collection).toBe("employees");
    expect(spec.filter.city).toEqual({ $eq: "Pune" });
  });

  it("generates a MongoDB aggregation pipeline for count questions", async () => {
    const { result } = await generateQuery({
      ...baseOptions,
      dialect: "mongodb",
      question: "How many orders are there?"
    });
    expect(result.status).toBe("success");
    const spec = JSON.parse(result.query!);
    expect(spec.operation).toBe("aggregate");
    expect(spec.collection).toBe("orders");
    expect(spec.pipeline).toEqual([{ $count: "count" }]);
  });

  it("infers top-N ordering and limit", async () => {
    const { result } = await generateQuery({
      ...baseOptions,
      dialect: "sqlite",
      question: "Show the top 5 employees by salary."
    });
    expect(result.status).toBe("success");
    expect(result.query).toMatch(/ORDER BY salary DESC/i);
    expect(result.query).toMatch(/LIMIT 5/i);
  });

  it("marks inferred identifiers and lists assumptions", async () => {
    const { result } = await generateQuery({
      ...baseOptions,
      dialect: "postgresql",
      question: "Find employees earning less than 50000."
    });
    expect(result.status).toBe("success");
    expect(result.inferredIdentifiers).toEqual(expect.arrayContaining(["employees", "salary"]));
    expect(result.assumptions.join(" ")).toMatch(/inferred/i);
  });

  it("asks for clarification when no table can be inferred", async () => {
    const { result } = await generateQuery({
      ...baseOptions,
      dialect: "sqlite",
      question: "Show me everything."
    });
    expect(result.status).toBe("needs_clarification");
    expect(result.needsClarification).toBe(true);
    expect(result.clarificationQuestion).toBeTruthy();
    expect(result.schemaContext).toBe("none");
  });

  it("still grounds against a provided schema when one exists", async () => {
    const { sampleSchema } = await import("./test-fixtures.js");
    const { result } = await generateQuery({
      inputLanguage: "en",
      outputLanguage: "en",
      dialect: "sqlite",
      schema: sampleSchema,
      provider: mock,
      question: "Show all employees in the Pune city."
    });
    expect(result.status).toBe("success");
    expect(result.schemaContext).toBe("provided");
    expect(result.inferredIdentifiers).toBeUndefined();
  });
});
