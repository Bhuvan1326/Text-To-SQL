import type { DialectId, MongoQuerySpec, SemanticIR } from "@querypilot/shared";

import type { LLMProvider } from "./llm-provider.js";
import { buildSchemaFreeIr, buildSemanticIr } from "./semantic-ir-builder.js";
import type { GenerationRequest, ProviderResponse } from "./types.js";

export class MockLLMProvider implements LLMProvider {
  readonly name = "mock";

  async generate(request: GenerationRequest): Promise<ProviderResponse> {
    if (request.schema.tables.length === 0) {
      return generateSchemaFreeResponse(request);
    }

    const tables = request.schema.tables.map((t) => ({
      name: t.name,
      columns: t.columns.map((c) => ({ ...c, sensitive: false })),
      foreignKeys: t.foreignKeys,
      indexes: [],
      approxRowCount: null,
      isView: false
    }));

    const { ir, groundingFailed, groundingIssue, selectedColumns } = buildSemanticIr(
      request.question,
      tables,
      request.dialect,
      { priorEntity: request.priorIr?.entity ?? null, priorMetric: request.priorIr?.metric ?? null }
    );

    if (groundingFailed) {
      return {
        status: "needs_clarification",
        dialect: request.dialect,
        queryType: null,
        query: null,
        explanation: null,
        tablesUsed: [],
        columnsUsed: [],
        assumptions: [],
        needsClarification: true,
        clarificationQuestion: clarificationQuestionFor(request, groundingIssue),
        confidence: null,
        warnings: [],
        ir: null
      };
    }

    const entityKey = ir.entity?.toLowerCase() ?? "";
    const table = request.schema.tables.find((t) => t.name.toLowerCase() === entityKey)!;
    const columns = selectedColumns.length > 0 ? selectedColumns : defaultColumnsFor(table, ir);

    if (request.dialect === "mongodb") {
      const spec = buildMongoSpec(ir, table.name, columns);
      const explanation = buildExplanation(request, ir, table.name, columns);
      const assumptions = buildAssumptions(request, ir);
      const warnings =
        request.schema.excludedSensitiveColumns.length > 0 ? [sensitiveColumnWarning(request)] : [];
      return {
        status: "success",
        dialect: request.dialect,
        queryType: spec.operation === "aggregate" ? "AGGREGATE" : "FIND",
        query: JSON.stringify(spec),
        explanation,
        tablesUsed: [table.name],
        columnsUsed: columns,
        assumptions,
        needsClarification: false,
        clarificationQuestion: null,
        confidence: 0.9,
        warnings,
        ir
      };
    }

    const query = buildQueryForDialect(request.dialect, table.name, columns, ir);
    const explanation = buildExplanation(request, ir, table.name, columns);
    const assumptions = buildAssumptions(request, ir);
    const warnings =
      request.schema.excludedSensitiveColumns.length > 0 ? [sensitiveColumnWarning(request)] : [];

    return {
      status: "success",
      dialect: request.dialect,
      queryType: "SELECT",
      query,
      explanation,
      tablesUsed: [table.name],
      columnsUsed: columns,
      assumptions,
      needsClarification: false,
      clarificationQuestion: null,
      confidence: 0.9,
      warnings,
      ir
    };
  }
}

function generateSchemaFreeResponse(request: GenerationRequest): ProviderResponse {
  const { ir, clarificationQuestion } = buildSchemaFreeIr(request.question, {
    priorEntity: request.priorIr?.entity ?? null,
    priorMetric: request.priorIr?.metric ?? null
  });

  if (clarificationQuestion || !ir.entity) {
    return {
      status: "needs_clarification",
      dialect: request.dialect,
      queryType: null,
      query: null,
      explanation: null,
      tablesUsed: [],
      columnsUsed: [],
      assumptions: [],
      needsClarification: true,
      clarificationQuestion:
        clarificationQuestion ?? "Could you clarify which table or collection this refers to?",
      confidence: null,
      warnings: [],
      ir
    };
  }

  const entityName = ir.entity;
  const columns = schemaFreeColumns(ir);

  if (request.dialect === "mongodb") {
    const mongoIr = unquoteStringFilters(ir);
    const spec = buildMongoSpec(mongoIr, entityName, columns);
    return {
      status: "success",
      dialect: request.dialect,
      queryType: spec.operation === "aggregate" ? "AGGREGATE" : "FIND",
      query: JSON.stringify(spec),
      explanation: buildExplanation(request, ir, entityName, columns),
      tablesUsed: [entityName],
      columnsUsed: columns,
      assumptions: buildAssumptions(request, ir),
      needsClarification: false,
      clarificationQuestion: null,
      confidence: 0.55,
      warnings: [],
      ir
    };
  }

  const query = buildQueryForDialect(request.dialect, entityName, columns, ir);
  return {
    status: "success",
    dialect: request.dialect,
    queryType: "SELECT",
    query,
    explanation: buildExplanation(request, ir, entityName, columns),
    tablesUsed: [entityName],
    columnsUsed: columns,
    assumptions: buildAssumptions(request, ir),
    needsClarification: false,
    clarificationQuestion: null,
    confidence: 0.55,
    warnings: [],
    ir
  };
}

function schemaFreeColumns(ir: SemanticIR): string[] {
  if (ir.intent === "count") return [];
  if (ir.groupBy.length > 0 && ir.metric) {
    return [...new Set([...ir.groupBy, ir.metric])];
  }
  if (ir.groupBy.length > 0) return [...new Set(ir.groupBy)];
  return [];
}

function unquoteStringFilters(ir: SemanticIR): SemanticIR {
  return {
    ...ir,
    filters: ir.filters.map((f) => ({
      ...f,
      value: /^'.*'$/.test(f.value) ? f.value.slice(1, -1).replace(/''/g, "'") : f.value
    }))
  };
}

function defaultColumnsFor(table: { columns: Array<{ name: string }> }, ir: SemanticIR): string[] {
  if (ir.groupBy.length > 0 && ir.metric) {
    return [...ir.groupBy, ir.metric];
  }
  if (ir.intent === "count") {
    return [];
  }
  if (ir.metric) {
    const nameCol = table.columns.find((c) => c.name.toLowerCase() === "name");
    return nameCol ? [nameCol.name, ir.metric] : [ir.metric];
  }
  return table.columns.map((c) => c.name);
}

function quoteCols(dialect: DialectId, cols: string[]): string {
  if (cols.length === 0) return "*";
  const quote = dialect === "mysql" ? "`" : '"';
  const needsQuoting = dialect === "postgresql" || dialect === "mysql";
  return cols.map((c) => (needsQuoting ? `${quote}${c}${quote}` : c)).join(", ");
}

function buildQueryForDialect(
  dialect: DialectId,
  tableName: string,
  columns: string[],
  ir: SemanticIR
): string {
  /* eslint-disable no-restricted-syntax */
  if (ir.intent === "count") {
    return `SELECT COUNT(*) AS count FROM ${tableName}`;
  }

  if (
    (ir.intent === "avg_min_max" || ir.intent === "group_comparison") &&
    ir.groupBy.length > 0 &&
    ir.metric
  ) {
    const groupCols = ir.groupBy.join(", ");
    const aggFn = ir.intent === "avg_min_max" ? "AVG" : "COUNT";
    const aggExpr = aggFn === "COUNT" ? "COUNT(*)" : `AVG(${ir.metric})`;
    const alias = aggFn === "COUNT" ? "count" : "avg_" + ir.metric;
    return `SELECT ${groupCols}, ${aggExpr} AS ${alias} FROM ${tableName} GROUP BY ${groupCols} ORDER BY ${alias} DESC LIMIT 100`;
  }

  if (ir.intent === "avg_min_max" && ir.metric) {
    return `SELECT AVG(${ir.metric}) AS avg_${ir.metric} FROM ${tableName}`;
  }

  if (ir.intent === "distinct") {
    const cols = columns.length > 0 ? columns.join(", ") : "*";
    return `SELECT DISTINCT ${cols} FROM ${tableName} LIMIT 1000`;
  }

  const selectCols = quoteCols(dialect, columns);
  let sql = `SELECT ${selectCols} FROM ${tableName}`;

  if (ir.filters.length > 0) {
    const clauses = ir.filters.map((f) => `${f.column} ${f.op} ${f.value}`);
    sql += ` WHERE ${clauses.join(" AND ")}`;
  }

  if (ir.metric && (ir.intent === "top_n" || ir.intent === "bottom_n")) {
    sql += ` ORDER BY ${ir.metric} ${ir.sortDirection === "descending" ? "DESC" : "ASC"}`;
  }

  const limit = ir.limit ?? (ir.intent === "top_n" || ir.intent === "bottom_n" ? 10 : 1000);
  sql += ` LIMIT ${limit}`;

  return sql;
  /* eslint-enable no-restricted-syntax */
}

const MONGO_OP_MAP: Record<string, string> = {
  "=": "$eq",
  "!=": "$ne",
  ">": "$gt",
  ">=": "$gte",
  "<": "$lt",
  "<=": "$lte"
};

function coerceMongoValue(value: string): unknown {
  const n = Number(value);
  return value.trim() !== "" && Number.isFinite(n) ? n : value;
}

function buildMongoSpec(ir: SemanticIR, collection: string, columns: string[]): MongoQuerySpec {
  const filter =
    ir.filters.length > 0
      ? Object.fromEntries(
          ir.filters.map((f) => [
            f.column,
            { [MONGO_OP_MAP[f.op] ?? "$eq"]: coerceMongoValue(f.value) }
          ])
        )
      : undefined;

  const isGrouped =
    ir.groupBy.length > 0 &&
    (ir.intent === "avg_min_max" || ir.intent === "group_comparison" || ir.intent === "group");

  if (ir.intent === "count" || isGrouped) {
    const pipeline: Array<Record<string, unknown>> = [];
    if (filter) pipeline.push({ $match: filter });
    if (ir.intent === "count") {
      pipeline.push({ $count: "count" });
    } else {
      const groupExpr =
        ir.groupBy.length === 1
          ? `$${ir.groupBy[0]}`
          : Object.fromEntries(ir.groupBy.map((c) => [c, `$${c}`]));
      const accumulator =
        ir.intent === "avg_min_max"
          ? { value: { $avg: `$${ir.metric ?? ir.groupBy[0]}` } }
          : { value: { $sum: `$${ir.metric ?? ir.groupBy[0]}` } };
      pipeline.push({
        $group: { _id: groupExpr, ...accumulator }
      });
      pipeline.push({ $sort: { value: -1 } });
      pipeline.push({ $limit: ir.limit ?? 100 });
    }
    return { operation: "aggregate", collection, pipeline };
  }

  const projection =
    columns.length > 0 ? Object.fromEntries(columns.map((c) => [c, 1])) : undefined;
  const sort =
    ir.metric && (ir.intent === "top_n" || ir.intent === "bottom_n")
      ? { [ir.metric]: ir.sortDirection === "descending" ? -1 : 1 }
      : undefined;
  const limit = ir.limit ?? (ir.intent === "top_n" || ir.intent === "bottom_n" ? 10 : 100);

  return {
    operation: "find",
    collection,
    ...(filter ? { filter } : {}),
    ...(projection ? { projection } : {}),
    ...(sort ? { sort } : {}),
    limit
  };
}

function buildExplanation(
  request: GenerationRequest,
  ir: SemanticIR,
  tableName: string,
  columns: string[]
): string {
  const templates: Record<
    "en" | "hi" | "mr",
    (args: { n: number | null; table: string; metric: string | null }) => string
  > = {
    en: ({ n, table, metric }) =>
      ir.intent === "top_n"
        ? `Shows the top ${n ?? 10} rows from ${table} ordered by ${metric ?? "the requested metric"} in descending order.`
        : ir.intent === "bottom_n"
          ? `Shows the bottom ${n ?? 10} rows from ${table} ordered by ${metric ?? "the requested metric"} in ascending order.`
          : ir.intent === "count"
            ? `Counts the number of rows in ${table}.`
            : ir.intent === "avg_min_max"
              ? `Computes the average of ${metric ?? "the requested metric"}${ir.groupBy.length > 0 ? ` grouped by ${ir.groupBy.join(", ")}` : ""} in ${table}.`
              : `Returns matching rows from ${table}${columns.length > 0 ? ` showing ${columns.join(", ")}` : ""}.`,
    hi: ({ n, table, metric }) =>
      ir.intent === "top_n"
        ? `${table} से ${metric ?? "मेट्रिक"} के अनुसार अवरोही क्रम में शीर्ष ${n ?? 10} पंक्तियाँ दिखाता है।`
        : `${table} से संबंधित परिणाम दिखाता है।`,
    mr: ({ n, table, metric }) =>
      ir.intent === "top_n"
        ? `${table} मधून ${metric ?? "मेट्रिक"} नुसार उतरत्या क्रमाने पहिल्या ${n ?? 10} नोंदी दाखवते.`
        : `${table} मधील संबंधित नोंदी दाखवते.`
  };

  const lang = request.outputLanguage in templates ? request.outputLanguage : "en";
  return templates[lang as "en" | "hi" | "mr"]({
    n: ir.limit,
    table: tableName,
    metric: ir.metric
  });
}

function buildAssumptions(request: GenerationRequest, ir: SemanticIR): string[] {
  const assumptions: string[] = [];
  if ((ir.intent === "top_n" || ir.intent === "bottom_n") && !ir.limit) {
    assumptions.push("No explicit count was given; defaulted to 10 rows.");
  }
  if (request.priorIr) {
    assumptions.push("Interpreted as a refinement of the previous question.");
  }
  return assumptions;
}

function sensitiveColumnWarning(request: GenerationRequest): string {
  const cols = request.schema.excludedSensitiveColumns
    .map((e) => `${e.table}.${e.column}`)
    .join(", ");
  return `The following columns were excluded from consideration because they appear sensitive: ${cols}.`;
}

function clarificationQuestionFor(request: GenerationRequest, issue: string | null): string {
  const templates: Record<"en" | "hi" | "mr", string> = {
    en: issue ?? "Could you clarify which table or column this question refers to?",
    hi: "कृपया स्पष्ट करें कि यह प्रश्न किस तालिका या कॉलम से संबंधित है?",
    mr: "कृपया स्पष्ट करा की हा प्रश्न कोणत्या टेबल किंवा कॉलमशी संबंधित आहे?"
  };
  const lang = request.outputLanguage in templates ? request.outputLanguage : "en";
  return templates[lang as "en" | "hi" | "mr"];
}
