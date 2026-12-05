import { describe, expect, it } from "vitest";

import { buildSemanticIr } from "./semantic-ir-builder.js";
import { sampleSchema } from "./test-fixtures.js";

describe("buildSemanticIr — English", () => {
  it("grounds a top-N ranking question", () => {
    const { ir, groundingFailed } = buildSemanticIr(
      "Show the top 10 employees by salary.",
      sampleSchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(false);
    expect(ir.entity).toBe("employees");
    expect(ir.metric).toBe("salary");
    expect(ir.intent).toBe("top_n");
    expect(ir.limit).toBe(10);
    expect(ir.sortDirection).toBe("descending");
  });

  it("grounds a bottom-N question", () => {
    const { ir } = buildSemanticIr(
      "Show the 5 employees with the lowest salary.",
      sampleSchema,
      "sqlite"
    );
    expect(ir.intent).toBe("bottom_n");
    expect(ir.sortDirection).toBe("ascending");
    expect(ir.limit).toBe(5);
  });

  it("grounds an average-by-group question", () => {
    const { ir } = buildSemanticIr("Show average salary by department.", sampleSchema, "sqlite");
    expect(ir.intent).toBe("avg_min_max");
    expect(ir.metric).toBe("salary");
    expect(ir.groupBy).toEqual(["department_id"]);
  });

  it("grounds a numeric filter question", () => {
    const { ir } = buildSemanticIr("Show orders above 50000.", sampleSchema, "sqlite");
    expect(ir.entity).toBe("orders");
    expect(ir.filters).toEqual([{ column: "amount", op: ">", value: "50000" }]);
  });

  it("grounds a count question", () => {
    const { ir } = buildSemanticIr("How many employees are there?", sampleSchema, "sqlite");
    expect(ir.intent).toBe("count");
    expect(ir.entity).toBe("employees");
  });

  it("returns groundingFailed for an unrecognized entity", () => {
    const { groundingFailed, groundingIssue } = buildSemanticIr(
      "Show the top 10 widgets by price.",
      sampleSchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(true);
    expect(groundingIssue).toBeTruthy();
  });

  it("returns groundingFailed when the metric doesn't exist on the grounded table", () => {
    const { groundingFailed } = buildSemanticIr(
      "Show the top 10 orders by salary.", // 'orders' has no salary column
      sampleSchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(true);
  });

  it("never invents an entity absent from the schema", () => {
    const { ir, groundingFailed } = buildSemanticIr("Show all invoices.", sampleSchema, "sqlite");
    expect(groundingFailed).toBe(true);
    expect(ir.entity).toBeNull();
  });
});

describe("buildSemanticIr — Hindi", () => {
  it("grounds a top-N ranking question in Hindi", () => {
    const { ir, groundingFailed } = buildSemanticIr(
      "सबसे अधिक वेतन वाले 10 कर्मचारियों को दिखाइए।",
      sampleSchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(false);
    expect(ir.entity).toBe("employees");
    expect(ir.metric).toBe("salary");
    expect(ir.intent).toBe("top_n");
    expect(ir.limit).toBe(10);
  });
});

describe("buildSemanticIr — Marathi", () => {
  it("grounds a filtered-names question in Marathi", () => {
    const { ir, groundingFailed, selectedColumns } = buildSemanticIr(
      "पुणे विभागातील सर्व कर्मचाऱ्यांची नावे दाखवा.",
      sampleSchema,
      "sqlite"
    );
    expect(groundingFailed).toBe(false);
    expect(ir.entity).toBe("employees");
    expect(selectedColumns).toContain("name");
  });

  it("grounds a top-N ranking question with Devanagari digits", () => {
    const { ir } = buildSemanticIr(
      "सर्वाधिक पगार असलेले १० कर्मचारी दाखवा",
      sampleSchema,
      "sqlite"
    );
    expect(ir.entity).toBe("employees");
    expect(ir.limit).toBe(10);
  });
});
