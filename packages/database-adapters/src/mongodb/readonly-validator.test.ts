import { describe, expect, it } from "vitest";

import { validateMongoQuery } from "./readonly-validator.js";

describe("validateMongoQuery — find", () => {
  it("allows a simple filter", () => {
    const result = validateMongoQuery({
      operation: "find",
      collection: "employees",
      filter: { salary: { $gt: 100000 } }
    });
    expect(result.validated).toBe(true);
  });

  it("allows projection, sort, and limit", () => {
    const result = validateMongoQuery({
      operation: "find",
      collection: "employees",
      filter: { department: "Engineering" },
      projection: { name: 1, salary: 1 },
      sort: { salary: -1 },
      limit: 10
    });
    expect(result.validated).toBe(true);
  });

  it("rejects $where (arbitrary JS execution)", () => {
    const result = validateMongoQuery({
      operation: "find",
      collection: "employees",
      filter: { $where: "function() { return true; }" }
    });
    expect(result.validated).toBe(false);
  });

  it("rejects unknown query operators", () => {
    const result = validateMongoQuery({
      operation: "find",
      collection: "employees",
      filter: { salary: { $drop: 1 } }
    });
    expect(result.validated).toBe(false);
    expect(result.issues.join(" ")).toContain("$drop");
  });

  it("rejects dangerous operators nested deep in a filter", () => {
    const result = validateMongoQuery({
      operation: "find",
      collection: "employees",
      filter: { a: { $or: [{ b: { $function: { body: "x", args: [], lang: "js" } } }] } }
    });
    expect(result.validated).toBe(false);
  });

  it("requires a collection name", () => {
    const result = validateMongoQuery({
      operation: "find",
      collection: "",
      filter: {}
    });
    expect(result.validated).toBe(false);
  });
});

describe("validateMongoQuery — aggregate", () => {
  it("allows a read-only pipeline", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [
        { $match: { department: "Engineering" } },
        { $group: { _id: "$department", avg: { $avg: "$salary" } } }
      ]
    });
    expect(result.validated).toBe(true);
  });

  it("rejects $out", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [{ $match: {} }, { $out: "admin_backup" }]
    });
    expect(result.validated).toBe(false);
    expect(result.issues.join(" ")).toContain("$out");
  });

  it("rejects $merge", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [{ $merge: { into: "other_collection" } }]
    });
    expect(result.validated).toBe(false);
  });

  it("rejects $function nested inside $project", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [
        { $project: { computed: { $function: { body: "function(){}", args: [], lang: "js" } } } }
      ]
    });
    expect(result.validated).toBe(false);
  });

  it("allows restricted equality-form $lookup", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [{ $lookup: { from: "salaries", localField: "id", foreignField: "emp", as: "s" } }]
    });
    expect(result.validated).toBe(true);
  });

  it("rejects $lookup with disallowed options", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [
        {
          $lookup: {
            from: "salaries",
            localField: "id",
            foreignField: "emp",
            as: "s",
            pipeline: [{ $match: {} }]
          }
        }
      ]
    });
    expect(result.validated).toBe(false);
  });

  it("rejects $lookup pipelines containing write stages", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [
        {
          $lookup: {
            from: "salaries",
            as: "s",
            pipeline: [{ $out: "exfil" }]
          }
        }
      ]
    });
    expect(result.validated).toBe(false);
  });

  it("rejects unknown aggregation stages", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [{ $eval: {} }]
    });
    expect(result.validated).toBe(false);
  });

  it("rejects disallowed accumulators in $group", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [{ $group: { _id: "$dept", x: { $accumulator: "x" } } }]
    });
    expect(result.validated).toBe(false);
  });

  it("allows $facet with recursively-validated sub-pipelines", () => {
    const ok = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [
        {
          $facet: {
            high: [{ $match: { salary: { $gt: 100 } } }],
            low: [{ $match: { salary: { $lte: 100 } } }]
          }
        }
      ]
    });
    expect(ok.validated).toBe(true);

    const bad = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [{ $facet: { evil: [{ $out: "x" }] } }]
    });
    expect(bad.validated).toBe(false);
  });

  it("allows common read-only stages", () => {
    const result = validateMongoQuery({
      operation: "aggregate",
      collection: "employees",
      pipeline: [
        { $match: {} },
        { $sort: { salary: -1 } },
        { $limit: 5 },
        { $project: { name: 1, dept: "$department" } },
        { $count: "total" }
      ]
    });
    expect(result.validated).toBe(true);
  });
});
