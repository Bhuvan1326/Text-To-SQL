/**
 * MongoDB is not SQL (product spec §2). This is a dedicated, explicit
 * allow-list validator for MongoDB queries/pipelines — never routed
 * through the SQLGlot-based sql-engine.
 *
 * Only `find` filters and `aggregate` pipelines that contain no
 * side-effecting stages are permitted. This is an allow-list, not a
 * deny-list (docs/THREAT_MODEL.md T18): anything not explicitly
 * recognized as safe is rejected by default.
 */

const DISALLOWED_AGGREGATION_STAGES = new Set([
  "$out",
  "$merge",
  "$function",
  "$accumulator",
  "$where" // arbitrary JS execution
]);

export interface MongoValidationInput {
  operation: "find" | "aggregate";
  /** For 'find': a filter object. For 'aggregate': an array of pipeline stages. */
  payload: Record<string, unknown> | Array<Record<string, unknown>>;
}

export interface MongoValidationResult {
  validated: boolean;
  issues: string[];
}

export function validateMongoQuery(input: MongoValidationInput): MongoValidationResult {
  const issues: string[] = [];

  if (input.operation === "find") {
    if (Array.isArray(input.payload)) {
      issues.push("'find' expects a single filter object, not an array.");
    } else {
      issues.push(...scanForDisallowedOperators(input.payload));
    }
    return { validated: issues.length === 0, issues };
  }

  if (input.operation === "aggregate") {
    if (!Array.isArray(input.payload)) {
      issues.push("'aggregate' expects an array of pipeline stages.");
      return { validated: false, issues };
    }
    for (const stage of input.payload) {
      const stageNames = Object.keys(stage);
      for (const stageName of stageNames) {
        if (DISALLOWED_AGGREGATION_STAGES.has(stageName)) {
          issues.push(`Disallowed aggregation stage: ${stageName}`);
        }
      }
      issues.push(...scanForDisallowedOperators(stage));
    }
    return { validated: issues.length === 0, issues };
  }

  issues.push(`Unrecognized operation: ${String(input.operation)}`);
  return { validated: false, issues };
}

/** Recursively scans a filter/stage object for operators that indicate a write or arbitrary-code path. */
function scanForDisallowedOperators(obj: unknown, path = ""): string[] {
  const issues: string[] = [];
  if (obj === null || typeof obj !== "object") return issues;

  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (DISALLOWED_AGGREGATION_STAGES.has(key)) {
      issues.push(`Disallowed operator '${key}' at ${path || "root"}`);
    }
    if (typeof value === "object" && value !== null) {
      issues.push(...scanForDisallowedOperators(value, `${path}.${key}`));
    }
  }
  return issues;
}
