import type { MongoQuerySpec } from "@text-to-sql/shared";

export type MongoValidationInput = MongoQuerySpec;

export interface MongoValidationResult {
  validated: boolean;
  issues: string[];
}

const ALLOWED_QUERY_OPERATORS = new Set([
  "$eq",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$ne",
  "$in",
  "$nin",
  "$exists",
  "$type",
  "$regex",
  "$options",
  "$mod",
  "$size",
  "$all",
  "$elemMatch",
  "$and",
  "$or",
  "$nor",
  "$not",
  "$expr",
  "$jsonSchema",
  "$text"
]);

const ALLOWED_AGGREGATION_STAGES = new Set([
  "$match",
  "$project",
  "$addFields",
  "$set",
  "$unset",
  "$replaceRoot",
  "$replaceWith",
  "$group",
  "$sort",
  "$limit",
  "$skip",
  "$count",
  "$unwind",
  "$sortByCount",
  "$bucket",
  "$bucketAuto",
  "$facet",
  "$redact",
  "$lookup"
]);

const DANGEROUS_OPERATORS = new Set([
  "$where",
  "$function",
  "$accumulator",
  "$out",
  "$merge",
  "$graphLookup",
  "$unionWith",
  "$currentOp",
  "$listSessions",
  "$killOp",
  "$planCacheStats"
]);

const ALLOWED_ACCUMULATORS = new Set([
  "$sum",
  "$avg",
  "$min",
  "$max",
  "$push",
  "$addToSet",
  "$first",
  "$last",
  "$count"
]);

const MAX_DEPTH = 25;
const MAX_NODES = 5_000;
const MAX_PIPELINE_STAGES = 50;

export function validateMongoQuery(input: MongoValidationInput): MongoValidationResult {
  const issues: string[] = [];
  const budget = { nodes: 0 };

  if (!input || typeof input !== "object") {
    return { validated: false, issues: ["Query spec must be an object."] };
  }
  if (typeof input.collection !== "string" || input.collection.length === 0) {
    issues.push("collection is required.");
  }

  if (input.operation === "find") {
    validateFind(input, issues, budget);
  } else if (input.operation === "aggregate") {
    validateAggregate(input, issues, budget);
  } else {
    issues.push(`Unrecognized operation: ${String((input as { operation?: unknown }).operation)}`);
  }

  return { validated: issues.length === 0, issues };
}

function validateFind(
  spec: Extract<MongoValidationInput, { operation: "find" }>,
  issues: string[],
  budget: { nodes: number }
): void {
  if (spec.filter !== undefined) {
    issues.push(...scanQueryObject(spec.filter, "filter", issues, budget, 0));
  }
  if (spec.projection !== undefined) {
    issues.push(...scanProjection(spec.projection, "projection", issues, budget));
  }
  if (spec.sort !== undefined) {
    issues.push(...scanSort(spec.sort, "sort"));
  }
  if (spec.limit !== undefined && (!Number.isInteger(spec.limit) || spec.limit < 1)) {
    issues.push("limit must be a positive integer.");
  }
  if (spec.skip !== undefined && (!Number.isInteger(spec.skip) || spec.skip < 0)) {
    issues.push("skip must be a non-negative integer.");
  }
}

function validateAggregate(
  spec: Extract<MongoValidationInput, { operation: "aggregate" }>,
  issues: string[],
  budget: { nodes: number }
): void {
  if (!Array.isArray(spec.pipeline)) {
    issues.push("'aggregate' expects a pipeline array.");
    return;
  }
  if (spec.pipeline.length === 0) {
    issues.push("Pipeline must not be empty.");
    return;
  }
  if (spec.pipeline.length > MAX_PIPELINE_STAGES) {
    issues.push(`Pipeline exceeds ${MAX_PIPELINE_STAGES} stages.`);
    return;
  }
  spec.pipeline.forEach((stage, i) => {
    if (!stage || typeof stage !== "object" || Array.isArray(stage)) {
      issues.push(`Pipeline stage ${i} must be an object.`);
      return;
    }
    const stageNames = Object.keys(stage);
    if (stageNames.length !== 1) {
      issues.push(`Pipeline stage ${i} must contain exactly one stage operator.`);
    }
    for (const name of stageNames) {
      if (!ALLOWED_AGGREGATION_STAGES.has(name)) {
        issues.push(`Disallowed aggregation stage: ${name}`);
        continue;
      }
      issues.push(...validateStageBody(name, stage[name], i, issues, budget, 0));
    }
  });
}

function validateStageBody(
  stage: string,
  body: unknown,
  stageIndex: number,
  issues: string[],
  budget: { nodes: number },
  depth: number
): string[] {
  const local: string[] = [];
  const path = `pipeline[${stageIndex}].${stage}`;

  if (depth > MAX_DEPTH) {
    local.push(`Nesting too deep at ${path}.`);
    return local;
  }

  switch (stage) {
    case "$match":
      if (!isPlainObject(body)) local.push(`${path} must be a query object.`);
      else local.push(...scanQueryObject(body, path, local, budget, depth + 1));
      break;

    case "$sort":
      if (!isPlainObject(body)) local.push(`${path} must be a sort object.`);
      else {
        for (const [field, dir] of Object.entries(body)) {
          if (
            dir !== 1 &&
            dir !== -1 &&
            dir !== "asc" &&
            dir !== "desc" &&
            dir !== "ascending" &&
            dir !== "descending"
          ) {
            local.push(`${path}.${field}: sort direction must be 1/-1 or asc/desc.`);
          }
        }
      }
      break;

    case "$limit":
    case "$skip":
      if (typeof body !== "number" || !Number.isInteger(body) || body < 0) {
        local.push(`${path} must be a non-negative integer.`);
      }
      break;

    case "$count":
      if (typeof body !== "string" || body.length === 0) {
        local.push(`${path} must be a string field name.`);
      }
      break;

    case "$unwind": {
      if (typeof body === "string") break;
      if (isPlainObject(body) && typeof body.path === "string" && body.path.startsWith("$")) {
        if (
          Object.keys(body).some(
            (k) => !["path", "includeArrayIndex", "preserveNullAndEmptyArrays"].includes(k)
          )
        ) {
          local.push(`${path} contains unsupported options.`);
        }
        break;
      }
      local.push(`${path} must be a field path string or {path, ...} object.`);
      break;
    }

    case "$group": {
      if (!isPlainObject(body)) {
        local.push(`${path} must be an object.`);
        break;
      }
      for (const [key, val] of Object.entries(body)) {
        if (key === "_id") {
          local.push(...scanExpression(val, `${path}._id`, local, budget, depth + 1));
        } else {
          if (!isPlainObject(val)) {
            local.push(`${path}.${key} must be an accumulator object.`);
            continue;
          }
          const accKeys = Object.keys(val);
          if (accKeys.length !== 1 || !ALLOWED_ACCUMULATORS.has(accKeys[0]!)) {
            local.push(`${path}.${key} uses a disallowed accumulator: ${accKeys.join(",")}`);
            continue;
          }
          local.push(
            ...scanExpression(
              val[accKeys[0]!],
              `${path}.${key}.${accKeys[0]}`,
              local,
              budget,
              depth + 1
            )
          );
        }
      }
      break;
    }

    case "$project":
    case "$addFields":
    case "$set": {
      if (!isPlainObject(body)) {
        local.push(`${path} must be an object.`);
        break;
      }
      for (const [field, expr] of Object.entries(body)) {
        if (expr === 0 || expr === 1 || expr === true || expr === false) continue;
        if (expr === "$" || (typeof expr === "string" && expr.startsWith("$"))) continue;
        local.push(...scanExpression(expr, `${path}.${field}`, local, budget, depth + 1));
      }
      break;
    }

    case "$unset": {
      const fields = Array.isArray(body) ? body : [body];
      for (const f of fields) {
        if (typeof f !== "string") local.push(`${path} entries must be field names.`);
      }
      break;
    }

    case "$replaceRoot":
    case "$replaceWith":
      if (
        !isPlainObject(body) ||
        (typeof body.newRoot !== "string" && !isPlainObject(body.newRoot))
      ) {
        local.push(`${path} must be {newRoot: <expression|path>}.`);
        break;
      }
      local.push(
        ...scanExpression(
          (body as Record<string, unknown>).newRoot,
          `${path}.newRoot`,
          local,
          budget,
          depth + 1
        )
      );
      break;

    case "$bucket":
    case "$bucketAuto": {
      if (!isPlainObject(body)) {
        local.push(`${path} must be an object.`);
        break;
      }
      if (typeof body.groupBy !== "string" || !body.groupBy.startsWith("$")) {
        local.push(`${path}.groupBy must be a field path.`);
      }
      local.push(...scanExpression(body.groupBy, `${path}.groupBy`, local, budget, depth + 1));
      if (Array.isArray(body.boundaries)) {
        for (const b of body.boundaries) {
          if (
            typeof b !== "number" &&
            typeof b !== "string" &&
            typeof b !== "boolean" &&
            !(b instanceof Date)
          ) {
            local.push(`${path}.boundaries must contain literals only.`);
          }
        }
      }
      if (Array.isArray(body.output)) {
        for (const o of body.output) {
          if (!isPlainObject(o) || typeof o._id !== "number") {
            local.push(`${path}.output entries must be {_id, default?} objects.`);
          }
        }
      }
      break;
    }

    case "$lookup": {
      if (!isPlainObject(body)) {
        local.push(`${path} must be an object.`);
        break;
      }
      const b = body as Record<string, unknown>;
      const keys = Object.keys(b);
      const hasJoin = typeof b.localField === "string" && typeof b.foreignField === "string";
      const hasPipeline = Array.isArray(b.pipeline);
      if (typeof b.from !== "string" || !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(b.from)) {
        local.push(`${path}.from must be a collection name.`);
      }
      if (typeof b.as !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(b.as)) {
        local.push(`${path}.as must be a valid output field name.`);
      }
      if (hasJoin && hasPipeline) {
        local.push(`${path} cannot combine localField/foreignField with pipeline.`);
      } else if (hasJoin) {
        for (const f of ["localField", "foreignField"] as const) {
          const v = b[f];
          if (
            typeof v !== "string" ||
            !/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(v)
          ) {
            local.push(`${path}.${f} must be a field path.`);
          }
        }
        const extra = keys.filter((k) => !["from", "localField", "foreignField", "as"].includes(k));
        if (extra.length > 0) {
          local.push(`${path} has unsupported options: ${extra.join(",")}.`);
        }
      } else if (hasPipeline) {
        const extra = keys.filter((k) => !["from", "as", "let", "pipeline"].includes(k));
        if (extra.length > 0) {
          local.push(`${path} has unsupported options: ${extra.join(",")}.`);
        }
        if (b.let !== undefined && !isPlainObject(b.let)) {
          local.push(`${path}.let must be an object of variable definitions.`);
        }
        const pipe = b.pipeline as unknown[];
        if (pipe.length === 0) local.push(`${path}.pipeline must not be empty.`);
        if (pipe.length > MAX_PIPELINE_STAGES) {
          local.push(`${path}.pipeline exceeds ${MAX_PIPELINE_STAGES} stages.`);
        }
        pipe.forEach((subStage, j) => {
          if (!isPlainObject(subStage)) {
            local.push(`${path}.pipeline[${j}] must be an object.`);
            return;
          }
          for (const subName of Object.keys(subStage)) {
            if (!ALLOWED_AGGREGATION_STAGES.has(subName)) {
              local.push(`Disallowed aggregation stage in lookup pipeline: ${subName}`);
              continue;
            }
            local.push(
              ...validateStageBody(
                subName,
                (subStage as Record<string, unknown>)[subName],
                j,
                local,
                budget,
                depth + 1
              )
            );
          }
        });
      } else {
        local.push(`${path} requires either localField+foreignField or a pipeline.`);
      }
      break;
    }

    case "$sortByCount": {
      if (typeof body !== "string" && !isPlainObject(body)) {
        local.push(`${path} must be a field path or {field, sortByCount?} object.`);
      } else if (isPlainObject(body) && typeof body.field !== "string") {
        local.push(`${path}.field must be a field path string.`);
      }
      break;
    }

    case "$redact":
      if (!isPlainObject(body)) local.push(`${path} must be a query object.`);
      else local.push(...scanQueryObject(body, path, local, budget, depth + 1));
      break;

    case "$facet": {
      if (!isPlainObject(body)) {
        local.push(`${path} must be an object of named pipelines.`);
        break;
      }
      for (const [name, subPipeline] of Object.entries(body)) {
        if (!Array.isArray(subPipeline)) {
          local.push(`${path}.${name} must be a pipeline array.`);
          continue;
        }
        subPipeline.forEach((subStage, j) => {
          if (!isPlainObject(subStage)) {
            local.push(`${path}.${name}[${j}] must be an object.`);
            return;
          }
          for (const subName of Object.keys(subStage)) {
            if (!ALLOWED_AGGREGATION_STAGES.has(subName)) {
              local.push(`Disallowed aggregation stage in facet '${name}': ${subName}`);
              continue;
            }
            local.push(
              ...validateStageBody(
                subName,
                (subStage as Record<string, unknown>)[subName],
                j,
                local,
                budget,
                depth + 1
              )
            );
          }
        });
      }
      break;
    }

    default:
      break;
  }
  return local;
}

function scanQueryObject(
  obj: Record<string, unknown>,
  path: string,
  issues: string[],
  budget: { nodes: number },
  depth: number
): string[] {
  const local: string[] = [];
  if (depth > MAX_DEPTH) return [`Nesting too deep at ${path}.`];
  if (++budget.nodes > MAX_NODES) return [`Query too complex at ${path}.`];

  for (const [key, value] of Object.entries(obj)) {
    if (key.startsWith("$")) {
      if (DANGEROUS_OPERATORS.has(key)) {
        local.push(`Disallowed operator '${key}' at ${path}`);
        continue;
      }
      if (!ALLOWED_QUERY_OPERATORS.has(key)) {
        local.push(`Unknown query operator '${key}' at ${path}`);
        continue;
      }
    } else if (key.includes("\0")) {
      local.push(`Invalid field name at ${path}`);
      continue;
    }
    if (isPlainObject(value) || Array.isArray(value)) {
      local.push(...scanQueryValue(value, `${path}.${key}`, local, budget, depth + 1));
    }
  }
  return local;
}

function scanQueryValue(
  value: unknown,
  path: string,
  issues: string[],
  budget: { nodes: number },
  depth: number
): string[] {
  if (depth > MAX_DEPTH) return [`Nesting too deep at ${path}.`];
  if (++budget.nodes > MAX_NODES) return [`Query too complex at ${path}.`];
  if (Array.isArray(value)) {
    const local: string[] = [];
    value.forEach((item, i) => {
      if (isPlainObject(item))
        local.push(...scanQueryObject(item, `${path}[${i}]`, local, budget, depth + 1));
    });
    return local;
  }
  if (isPlainObject(value)) return scanQueryObject(value, path, issues, budget, depth + 1);
  return [];
}

function scanExpression(
  expr: unknown,
  path: string,
  issues: string[],
  budget: { nodes: number },
  depth: number
): string[] {
  const local: string[] = [];
  if (expr === null || typeof expr !== "object") return local;
  if (depth > MAX_DEPTH) return [`Nesting too deep at ${path}.`];
  if (++budget.nodes > MAX_NODES) return [`Expression too complex at ${path}.`];

  if (Array.isArray(expr)) {
    expr.forEach((item, i) =>
      local.push(...scanExpression(item, `${path}[${i}]`, local, budget, depth + 1))
    );
    return local;
  }
  for (const [key, val] of Object.entries(expr as Record<string, unknown>)) {
    if (key.startsWith("$") && DANGEROUS_OPERATORS.has(key)) {
      local.push(`Disallowed operator '${key}' at ${path}`);
      continue;
    }
    if (isPlainObject(val) || Array.isArray(val)) {
      local.push(...scanExpression(val, `${path}.${key}`, local, budget, depth + 1));
    }
  }
  return local;
}

function scanProjection(
  spec: Record<string, unknown>,
  path: string,
  issues: string[],
  budget: { nodes: number }
): string[] {
  const local: string[] = [];
  for (const [field, expr] of Object.entries(spec)) {
    if (expr === 0 || expr === 1 || expr === true || expr === false) continue;
    if (expr === "$" || (typeof expr === "string" && expr.startsWith("$"))) continue;
    local.push(...scanExpression(expr, `${path}.${field}`, local, budget, 0));
  }
  return local;
}

function scanSort(spec: Record<string, unknown>, path: string): string[] {
  const local: string[] = [];
  for (const [field, dir] of Object.entries(spec)) {
    if (![1, -1, "asc", "desc", "ascending", "descending"].includes(dir as never)) {
      local.push(`${path}.${field}: sort direction must be 1/-1 or asc/desc.`);
    }
  }
  return local;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
