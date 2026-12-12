import type { SchemaTable } from "@text-to-sql/shared";
import { describe, expect, it } from "vitest";

import { MockLLMProvider } from "./mock-llm-provider.js";
import { generateQuery } from "./query-generator.js";
import { sampleSchema } from "./test-fixtures.js";
import type { GenerationRequest, ProviderResponse } from "./types.js";

const mock = new MockLLMProvider();

function countingProvider(inner = mock) {
  let calls = 0;
  return {
    calls: () => calls,
    provider: {
      name: inner.name,
      generate: async (req: GenerationRequest): Promise<ProviderResponse> => {
        calls += 1;
        return inner.generate(req);
      }
    }
  };
}

const baseOptions = {
  inputLanguage: "en" as const,
  outputLanguage: "en" as const,
  dialect: "sqlite" as const,
  schema: sampleSchema
};

describe("generateQuery — sensitive-column approval workflow", () => {
  it("generates normally for questions that only use normal columns", async () => {
    const { provider } = countingProvider();
    const { result, pendingSensitiveApprovals } = await generateQuery({
      ...baseOptions,
      question: "Show all employees in the Pune city.",
      provider
    });
    expect(pendingSensitiveApprovals).toEqual([]);
    expect(result.status).toBe("success");
    expect(result.query).toContain("city");
    expect(result.approvalRequest).toBeNull();
  });

  it("pauses with an approval-required outcome when a sensitive column is requested without approval", async () => {
    const spy = countingProvider();
    const { result, pendingSensitiveApprovals } = await generateQuery({
      ...baseOptions,
      question: "Display top 50 salary from employees table",
      provider: spy.provider
    });

    expect(spy.calls()).toBe(0);
    expect(pendingSensitiveApprovals).toEqual([
      expect.objectContaining({ table: "employees", column: "salary" })
    ]);
    expect(result.status).toBe("needs_clarification");
    expect(result.needsClarification).toBe(true);
    expect(result.clarificationQuestion).toMatch(/salary/i);
    expect(result.clarificationQuestion).toMatch(/sensitive/i);
    expect(result.clarificationQuestion).not.toMatch(/could not find/i);
  });

  it("generates the expected query once the sensitive column is approved", async () => {
    const { result, pendingSensitiveApprovals } = await generateQuery({
      ...baseOptions,
      question: "Display top 50 salary from employees table",
      provider: mock,
      approvedSensitiveColumns: new Set(["employees.salary"])
    });

    expect(pendingSensitiveApprovals).toEqual([]);
    expect(result.status).toBe("success");
    expect(result.query).toContain("salary");
    expect(result.query).toContain("salary DESC");
    expect(result.query).toContain("employees.id");
    expect(result.query).toContain("LIMIT 50");
  });

  it("still produces a genuine missing-column clarification for truly absent metrics", async () => {
    const { result, pendingSensitiveApprovals } = await generateQuery({
      ...baseOptions,
      question: "Display top 50 total revenue from employees table",
      provider: mock
    });

    expect(pendingSensitiveApprovals).toEqual([]);
    expect(result.status).toBe("needs_clarification");
    expect(result.clarificationQuestion).toMatch(/could not be found/i);
  });

  it("ignores approvals for columns the query does not depend on", async () => {
    const spy = countingProvider();
    const { result, pendingSensitiveApprovals } = await generateQuery({
      ...baseOptions,
      question: "Display top 50 salary from employees table",
      provider: spy.provider,
      approvedSensitiveColumns: new Set(["employees.email"])
    });

    expect(pendingSensitiveApprovals).toEqual([
      expect.objectContaining({ table: "employees", column: "salary" })
    ]);
    expect(spy.calls()).toBe(0);
    expect(result.status).toBe("needs_clarification");
  });

  it("detects ambiguous metric references instead of silently picking one", async () => {
    const ambiguousSchema: SchemaTable[] = [
      {
        name: "sales",
        columns: [
          { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
          { name: "total", type: "NUMERIC", nullable: true, primaryKey: false, sensitive: false },
          { name: "amount", type: "NUMERIC", nullable: true, primaryKey: false, sensitive: false }
        ],
        foreignKeys: [],
        indexes: [],
        approxRowCount: 5,
        isView: false
      }
    ];
    const { result } = await generateQuery({
      ...baseOptions,
      schema: ambiguousSchema,
      question: "Show total amount for sales",
      provider: mock
    });
    expect(result.status).toBe("needs_clarification");
    expect(result.clarificationQuestion).toMatch(/multiple columns/i);
  });

  it("detects sensitive columns referenced via grouping, not just metrics", async () => {
    const staffSchema: SchemaTable[] = [
      {
        name: "staff",
        columns: [
          { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
          { name: "name", type: "TEXT", nullable: false, primaryKey: false, sensitive: false },
          { name: "region", type: "TEXT", nullable: true, primaryKey: false, sensitive: true }
        ],
        foreignKeys: [],
        indexes: [],
        approxRowCount: 5,
        isView: false
      }
    ];
    const spy = countingProvider();
    const { pendingSensitiveApprovals } = await generateQuery({
      ...baseOptions,
      schema: staffSchema,
      question: "Show staff grouped by region",
      provider: spy.provider
    });
    const dep = pendingSensitiveApprovals.find((d) => d.column === "region");
    expect(dep).toBeDefined();
    expect(spy.calls()).toBe(0);
  });
});
