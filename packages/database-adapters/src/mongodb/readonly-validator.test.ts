import { describe, expect, it } from "vitest";

import { validateMongoQuery } from "./readonly-validator.js";

describe("validateMongoQuery — find", () => {
  it("allows a simple filter", () => {
    const result = validateMongoQuery({ operation: "find", payload: { salary: { $gt: 100000 } } });
    expect(result.validated).toBe(true);
  });

  it("rejects an array payload for find", () => {
    const result = validateMongoQuery({
      operation: "find",
      payload: [{ a: 1 }] as unknown as Record<string, unknown>
    });
    expect(result.validated).toBe(false);
  });

  it("rejects $where (arbitrary JS execution)", () => {
    const result = validateMongoQuery({
      operation: "find",
      payload: { $where: "function() { return true; }" }
    });
    expect(result.validated).toBe(false);
  });
});

describe("validateMongoQuery — aggregate", () => {
  it("allows a read-only pipeline", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      payload: [
        { $match: { department: "Engineering" } },
        { $group: { _id: "$department", avg: { $avg: "$salary" } } }
      ]
    });
    expect(result.validated).toBe(true);
  });

  it("rejects $out", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      payload: [{ $match: {} }, { $out: "admin_backup" }]
    });
    expect(result.validated).toBe(false);
    expect(result.issues[0]).toContain("$out");
  });

  it("rejects $merge", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      payload: [{ $merge: { into: "other_collection" } }]
    });
    expect(result.validated).toBe(false);
  });

  it("rejects $function nested anywhere in a stage", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      payload: [
        { $project: { computed: { $function: { body: "function(){}", args: [], lang: "js" } } } }
      ]
    });
    expect(result.validated).toBe(false);
  });

  it("rejects a non-array payload", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      payload: { $match: {} } as unknown as Array<Record<string, unknown>>
    });
    expect(result.validated).toBe(false);
  });
});
