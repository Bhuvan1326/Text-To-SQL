import { describe, expect, it } from "vitest";

import { compareResults, type ExecuteReadOnlyResult } from "./compare.js";

function result(rows: unknown[][], cols = ["a", "b"]): ExecuteReadOnlyResult {
  return {
    columns: cols.map((name) => ({ name, type: "unknown" })),
    rows,
    truncated: false,
    executionTimeMs: 1
  } as unknown as ExecuteReadOnlyResult;
}

const expected = (rows: unknown[][]) => ({
  columns: ["a", "b"],
  rows
});

describe("compareResults — unordered tolerance", () => {
  it("accepts float representation noise in unordered results", () => {
    const cmp = compareResults(
      result([
        ["Alice Checking", 84.114285],
        ["Bob Savings", 12.5]
      ]),
      expected([
        ["Bob Savings", 12.5],
        ["Alice Checking", 84.114286]
      ])
    );
    expect(cmp.passed).toBe(true);
    expect(cmp.detail).toContain("tolerance-applied");
  });

  it("still rejects genuine numeric differences", () => {
    const cmp = compareResults(
      result([["x", 3]]),
      expected([["x", 3.5]])
    );
    expect(cmp.passed).toBe(false);
  });

  it("still rejects integer differences", () => {
    const cmp = compareResults(
      result([["x", 5]]),
      expected([["x", 6]])
    );
    expect(cmp.passed).toBe(false);
  });

  it("still rejects string differences", () => {
    const cmp = compareResults(
      result([["x", "alpha"]]),
      expected([["x", "beta"]])
    );
    expect(cmp.passed).toBe(false);
  });

  it("does not let tolerance mask missing rows", () => {
    const cmp = compareResults(
      result([["x", 1.0]]),
      expected([
        ["x", 1.0],
        ["y", 2.0]
      ])
    );
    expect(cmp.passed).toBe(false);
  });
});

describe("compareResults — oracle empty-string semantics", () => {
  it("treats '' and NULL as equivalent when emptyStringIsNull is set", () => {
    const cmp = compareResults(
      result([[1, null]]),
      expected([[1, ""]]),
      { emptyStringIsNull: true }
    );
    expect(cmp.passed).toBe(true);
  });

  it("distinguishes '' from NULL without the flag", () => {
    const cmp = compareResults(result([[1, null]]), expected([[1, ""]]));
    expect(cmp.passed).toBe(false);
  });

  it("applies the flag on the ordered path too", () => {
    const cmp = compareResults(
      result([[1, null]]),
      { columns: ["a", "b"], rows: [[1, ""]], ordered: true },
      { emptyStringIsNull: true }
    );
    expect(cmp.passed).toBe(true);
  });
});
