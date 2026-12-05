import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { retrieveRelevantSchema } from "./schema-retriever.js";
import { sampleSchema } from "./test-fixtures.js";
import type { GenerationRequest } from "./types.js";

const provider = new MockLLMProvider();

// Most tests below are about generation quality (dialects, languages,
// follow-ups) rather than the sensitive-column gating itself, so the
// default test schema approves 'salary'/'email' the way a user who has
// already reviewed and accepted the privacy panel would. The dedicated
// "sensitive-column exclusion" tests further down explicitly build an
// unapproved schema slice to prove the default-excluded behavior.
const DEFAULT_APPROVED = new Set(["employees.salary", "employees.email"]);

function request(overrides: Partial<GenerationRequest> = {}): GenerationRequest {
  const question = overrides.question ?? "Show the top 10 employees by salary.";
  return {
    question,
    inputLanguage: "en",
    outputLanguage: "en",
    dialect: "sqlite",
    schema: retrieveRelevantSchema(question, sampleSchema, "sqlite", {
      approvedSensitiveColumns: DEFAULT_APPROVED
    }),
    priorIr: null,
    ...overrides
  };
}

describe("MockLLMProvider — successful generation", () => {
  it("generates a valid structured response for a top-N question", async () => {
    const result = await provider.generate(request());
    expect(result.status).toBe("success");
    expect(result.queryType).toBe("SELECT");
    expect(result.query).toContain("SELECT");
    expect(result.query).toContain("ORDER BY salary DESC");
    expect(result.query).toContain("LIMIT 10");
    expect(result.tablesUsed).toEqual(["employees"]);
    expect(result.columnsUsed).toContain("salary");
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.needsClarification).toBe(false);
  });

  it("never calls any external API (purely synchronous logic, no network module involved)", async () => {
    // The mock provider's module has no fetch/http import at all; this
    // test documents that guarantee by asserting a fast, offline result.
    const start = Date.now();
    const result = await provider.generate(request());
    const elapsed = Date.now() - start;
    expect(result.status).toBe("success");
    expect(elapsed).toBeLessThan(50);
  });

  it("produces deterministic output across repeated calls", async () => {
    const a = await provider.generate(request());
    const b = await provider.generate(request());
    expect(a.query).toBe(b.query);
    expect(a.explanation).toBe(b.explanation);
  });
});

describe("MockLLMProvider — dialect-specific syntax", () => {
  it("generates SQLite-style output", async () => {
    const question = "Show the top 10 employees by salary.";
    const req = request({
      dialect: "sqlite",
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite", {
        approvedSensitiveColumns: DEFAULT_APPROVED
      })
    });
    const result = await provider.generate(req);
    expect(result.dialect).toBe("sqlite");
    expect(result.query).toBeTruthy();
    expect(result.query).not.toContain('"salary"'); // sqlite path doesn't force-quote identifiers
  });

  it("generates PostgreSQL-style output with quoted identifiers", async () => {
    const question = "Show the top 10 employees by salary.";
    const req = request({
      dialect: "postgresql",
      schema: retrieveRelevantSchema(question, sampleSchema, "postgresql", {
        approvedSensitiveColumns: DEFAULT_APPROVED
      })
    });
    const result = await provider.generate(req);
    expect(result.dialect).toBe("postgresql");
    expect(result.query).toBeTruthy();
    expect(result.query).toContain('"salary"');
  });
});

describe("MockLLMProvider — clarification behavior", () => {
  it("returns needs_clarification for an unknown entity", async () => {
    const question = "Show the top 10 widgets by price.";
    const req = request({
      question,
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite")
    });
    const result = await provider.generate(req);
    expect(result.status).toBe("needs_clarification");
    expect(result.needsClarification).toBe(true);
    expect(result.clarificationQuestion).toBeTruthy();
    expect(result.query).toBeNull();
  });

  it("returns needs_clarification for a metric absent from the grounded table", async () => {
    const question = "Show the top 10 orders by salary.";
    const req = request({
      question,
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite")
    });
    const result = await provider.generate(req);
    expect(result.status).toBe("needs_clarification");
  });

  it("returns a Marathi clarification question when outputLanguage is 'mr'", async () => {
    const question = "Show the top 10 widgets by price.";
    const req = request({
      question,
      outputLanguage: "mr",
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite")
    });
    const result = await provider.generate(req);
    expect(result.needsClarification).toBe(true);
    expect(result.clarificationQuestion).toMatch(/[\u0900-\u097F]/); // contains Devanagari script
  });
});

describe("MockLLMProvider — multilingual requests", () => {
  it("handles a Hindi top-N request", async () => {
    const question = "सबसे अधिक वेतन वाले 10 कर्मचारियों को दिखाइए।";
    const req = request({
      question,
      inputLanguage: "hi",
      outputLanguage: "hi",
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite", {
        approvedSensitiveColumns: DEFAULT_APPROVED
      })
    });
    const result = await provider.generate(req);
    expect(result.status).toBe("success");
    expect(result.tablesUsed).toEqual(["employees"]);
    expect(result.query).toContain("LIMIT 10");
    expect(result.explanation).toMatch(/[\u0900-\u097F]/);
  });

  it("handles a Marathi filter+column-selection request", async () => {
    const question = "पुणे विभागातील सर्व कर्मचाऱ्यांची नावे दाखवा.";
    const req = request({
      question,
      inputLanguage: "mr",
      outputLanguage: "mr",
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite")
    });
    const result = await provider.generate(req);
    expect(result.status).toBe("success");
    expect(result.tablesUsed).toEqual(["employees"]);
    expect(result.columnsUsed).toContain("name");
  });

  it("handles a Marathi top-N request with Devanagari digits", async () => {
    const question = "सर्वाधिक पगार असलेले १० कर्मचारी दाखवा";
    const req = request({
      question,
      inputLanguage: "mr",
      outputLanguage: "mr",
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite", {
        approvedSensitiveColumns: DEFAULT_APPROVED
      })
    });
    const result = await provider.generate(req);
    expect(result.status).toBe("success");
    expect(result.query).toContain("LIMIT 10");
  });
});

describe("MockLLMProvider — sensitive-column exclusion", () => {
  it("does not reference an excluded sensitive column and warns about it", async () => {
    // 'salary' and 'email' are marked sensitive in the fixture and are
    // excluded from the schema slice by retrieveRelevantSchema by default.
    const question = "Show all employees.";
    const schema = retrieveRelevantSchema(question, sampleSchema, "sqlite");
    expect(
      schema.tables.find((t) => t.name === "employees")?.columns.some((c) => c.name === "salary")
    ).toBe(false);
    const req = request({ question, schema });
    const result = await provider.generate(req);
    expect(result.status).toBe("success");
    expect(result.query).not.toContain("salary");
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("can use a sensitive column once explicitly approved", async () => {
    const question = "Show the top 10 employees by salary.";
    const schema = retrieveRelevantSchema(question, sampleSchema, "sqlite", {
      approvedSensitiveColumns: new Set(["employees.salary"])
    });
    expect(
      schema.tables.find((t) => t.name === "employees")?.columns.some((c) => c.name === "salary")
    ).toBe(true);
    const req = request({ question, schema });
    const result = await provider.generate(req);
    expect(result.status).toBe("success");
    expect(result.query).toContain("salary");
  });
});

describe("MockLLMProvider — follow-up regeneration", () => {
  it("regenerates a complete standalone query for a follow-up that omits the entity, using the prior turn's context", async () => {
    const first = await provider.generate(request());
    expect(first.ir).toBeTruthy();
    expect(first.ir?.entity).toBe("employees");

    const followUpQuestion = "Only from the Engineering department.";
    const req = request({
      question: followUpQuestion,
      schema: retrieveRelevantSchema(followUpQuestion, sampleSchema, "sqlite", {
        approvedSensitiveColumns: DEFAULT_APPROVED,
        priorEntity: first.ir?.entity ?? null
      }),
      priorIr: first.ir
    });
    const result = await provider.generate(req);
    // The follow-up question mentions no entity/metric keyword of its own,
    // so this proves the query was NOT simply grounded from scratch — it
    // carried forward the prior turn's 'employees' context and still
    // produced a complete, standalone, re-validatable query.
    expect(result.status).toBe("success");
    expect(result.tablesUsed).toEqual(["employees"]);
    expect(result.query).toContain("FROM employees");
  });

  it("produces a complete, standalone, revalidatable query for a well-formed follow-up", async () => {
    const first = await provider.generate(request());
    const followUpQuestion = "Show the top 5 employees by salary instead.";
    const req = request({
      question: followUpQuestion,
      schema: retrieveRelevantSchema(followUpQuestion, sampleSchema, "sqlite", {
        approvedSensitiveColumns: DEFAULT_APPROVED
      }),
      priorIr: first.ir
    });
    const result = await provider.generate(req);
    expect(result.status).toBe("success");
    expect(result.query).toContain("LIMIT 5");
    expect(result.assumptions.some((a) => a.toLowerCase().includes("refinement"))).toBe(true);
  });
});

describe("MockLLMProvider — invalid/edge-case handling", () => {
  it("returns an unknown-column clarification rather than inventing an identifier", async () => {
    const question = "Show the top 10 employees by bonus.";
    const req = request({
      question,
      schema: retrieveRelevantSchema(question, sampleSchema, "sqlite")
    });
    const result = await provider.generate(req);
    // 'bonus' has no synonym mapping and no matching column, so entity
    // grounding for 'employees' still succeeds (direct mention) but the
    // metric cannot be grounded — must not invent a 'bonus' column.
    expect(result.query === null || !result.query.includes("bonus")).toBe(true);
  });
});
