import { describe, expect, it } from "vitest";

import { ProviderResponseError } from "./llm-provider.js";
import type { LLMProvider } from "./llm-provider.js";
import { generateQuery } from "./query-generator.js";
import { sampleSchema } from "./test-fixtures.js";
import type { GenerationRequest, ProviderResponse } from "./types.js";

function okResponse(query: string): ProviderResponse {
  return {
    status: "success",
    dialect: "sqlite",
    queryType: "SELECT",
    query,
    explanation: "test",
    tablesUsed: ["employees"],
    columnsUsed: ["salary", "department_id"],
    assumptions: [],
    needsClarification: false,
    clarificationQuestion: null,
    confidence: null,
    warnings: [],
    ir: null
  };
}

function baseOptions(provider: LLMProvider) {
  return {
    question: "Show average salary by department.",
    inputLanguage: "en" as const,
    outputLanguage: "en" as const,
    dialect: "sqlite" as const,
    schema: sampleSchema,
    provider,
    approvedSensitiveColumns: new Set(["employees.salary", "employees.email"])
  };
}

describe("semantic validation + bounded regeneration", () => {
  it("retries once with correction context and keeps the corrected query", async () => {
    const requests: GenerationRequest[] = [];
    const provider: LLMProvider = {
      name: "stub",
      async generate(req) {
        requests.push(req);
        if (requests.length === 1) {
          return okResponse("SELECT AVG(salary) AS avg_salary FROM employees");
        }
        expect(req.correctionContext?.length).toBeGreaterThan(0);
        expect(req.correctionContext?.join(" ")).toMatch(/GROUP BY/i);
        return okResponse(
          "SELECT departments.name, AVG(salary) AS avg_salary FROM employees JOIN departments ON employees.department_id = departments.id GROUP BY departments.name"
        );
      }
    };

    const { result } = await generateQuery(baseOptions(provider));
    expect(requests).toHaveLength(2);
    expect(result.status).toBe("success");
    expect(result.query).toMatch(/GROUP BY departments\.name/i);
    expect(result.semanticValidation?.passed).toBe(true);
    expect(result.executionEligible).toBe(true);
    expect(result.complexity).toBe("hard");
  });

  it("returns honest failure metadata when regeneration still misses requirements", async () => {
    const provider: LLMProvider = {
      name: "stub",
      async generate() {
        return okResponse("SELECT AVG(salary) AS avg_salary FROM employees");
      }
    };

    const { result } = await generateQuery(baseOptions(provider));
    expect(result.status).toBe("success");
    expect(result.semanticValidation?.passed).toBe(false);
    expect(result.semanticValidation?.issues.length).toBeGreaterThan(0);
    expect(result.executionEligible).toBe(false);
    expect(result.warnings.join(" ")).toMatch(/Semantic validation failed/i);
  });

  it("does not retry when the first response already satisfies the plan", async () => {
    let calls = 0;
    const provider: LLMProvider = {
      name: "stub",
      async generate() {
        calls += 1;
        return okResponse(
          "SELECT departments.name, AVG(salary) AS avg_salary FROM employees JOIN departments ON employees.department_id = departments.id GROUP BY departments.name"
        );
      }
    };
    const { result } = await generateQuery(baseOptions(provider));
    expect(calls).toBe(1);
    expect(result.semanticValidation?.passed).toBe(true);
  });
});

describe("provider failure handling", () => {
  it("propagates ProviderResponseError for malformed model output", async () => {
    const provider: LLMProvider = {
      name: "stub",
      async generate() {
        throw new ProviderResponseError("Model response was not valid JSON.", "not json");
      }
    };
    await expect(generateQuery(baseOptions(provider))).rejects.toBeInstanceOf(
      ProviderResponseError
    );
  });

  it("handles a success status with no query without crashing", async () => {
    const provider: LLMProvider = {
      name: "stub",
      async generate() {
        return { ...okResponse(""), query: null, status: "success" as const };
      }
    };
    const { result } = await generateQuery(baseOptions(provider));
    expect(result.query).toBeNull();
    expect(["success", "error", "needs_clarification"]).toContain(result.status);
  });
});
