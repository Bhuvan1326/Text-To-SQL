import { setOpKeyword, setOpVersionNote } from "@text-to-sql/shared";
import type { DialectId, MongoQuerySpec, SemanticIR } from "@text-to-sql/shared";

import type { LLMProvider } from "./llm-provider.js";
import { buildSchemaFreeIr, buildSemanticIr } from "./semantic-ir-builder.js";
import type { GenerationRequest, ProviderResponse } from "./types.js";

const AGG_EXPR_COLUMN_RE = /^(SUM|AVG|MIN|MAX|COUNT)\s*\(/i;
const INT_COLUMN_TYPE_RE = /^(?:tinyint|smallint|mediumint|int|integer|bigint|serial|bigserial)\b/i;
const AVG_SIMPLE_ARG_RE = /\bAVG\s*\(\s*([a-z_][\w.]*)\s*\)/gi;

function coerceIntegerAvgForMssql(
  sql: string,
  dialect: DialectId,
  schema: GenerationRequest["schema"]
): string {
  if (dialect !== "mssql") return sql;
  const intQualified = new Set<string>();
  const intBare = new Set<string>();
  const nonIntBare = new Set<string>();
  for (const t of schema.tables) {
    for (const c of t.columns) {
      const bare = c.name.toLowerCase();
      if (INT_COLUMN_TYPE_RE.test(c.type ?? "")) {
        intQualified.add(`${t.name}.${c.name}`.toLowerCase());
        intBare.add(bare);
      } else {
        nonIntBare.add(bare);
      }
    }
  }
  if (intQualified.size === 0) return sql;
  return sql.replace(AVG_SIMPLE_ARG_RE, (match, arg: string) => {
    const a = arg.toLowerCase();
    const isInt = a.includes(".") ? intQualified.has(a) : intBare.has(a) && !nonIntBare.has(a);
    return isInt ? `AVG(CAST(${arg} AS FLOAT))` : match;
  });
}

export class MockLLMProvider implements LLMProvider {
  readonly name = "mock";

  async generate(request: GenerationRequest): Promise<ProviderResponse> {
    if (request.schema.tables.length === 0) {
      return generateSchemaFreeResponse(request, (r) => this.generate(r));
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

    const setOpResponse = await trySetOperation(request, ir, (r) => this.generate(r));
    if (setOpResponse) return setOpResponse;

    const entityKey = ir.entity?.toLowerCase() ?? "";
    const table = request.schema.tables.find((t) => t.name.toLowerCase() === entityKey)!;
    const filterCols = new Set(
      ir.filters.map((f) => f.column.toLowerCase().split(".").pop() ?? f.column.toLowerCase())
    );
    const onlyFilterCols =
      selectedColumns.length > 0 && selectedColumns.every((c) => filterCols.has(c.toLowerCase()));
    const effectiveSelected = onlyFilterCols ? [] : selectedColumns;
    const columns = withRowIdentityColumn(
      ensureMetricColumn(
        effectiveSelected.length > 0 ? effectiveSelected : defaultColumnsFor(table, ir),
        ir
      ),
      table,
      ir
    );
    const tablesUsed = [
      table.name,
      ...(ir.joins ?? []).map((j) => j.table).filter((t) => t !== table.name)
    ];

    let sqlIr = ir;
    let sqlColumns = columns;
    if (request.dialect !== "mongodb" && (ir.joins?.length ?? 0) > 0) {
      sqlIr = qualifyIrForJoins(ir, tables);
      const entityName = ir.entity ?? table.name;
      const joinNames = new Set(ir.joins!.map((j) => j.table.toLowerCase()));
      const ownerTables = ownerTablesFor(entityName, joinNames, tables);
      const extras = joinMentionedColumns(request.question, ir.joins!, tables);
      sqlColumns = [
        ...new Set([
          ...columns.map((c) => qualifyColumnRef(c, ownerTables)),
          ...extras.map((e) => qualifyColumnRef(e, ownerTables))
        ])
      ];
    }
    const columnsUsed = referencedColumns(sqlIr, sqlColumns);

    if (request.dialect === "mongodb") {
      const mongoIr = mongoSafeIr(unquoteStringFilters(ir));
      const spec = buildMongoSpec(mongoIr, table.name, effectiveSelected);
      const explanation = buildExplanation(request, ir, table.name, columns);
      const assumptions = buildAssumptions(request, ir);
      const warnings = mongoWarnings(request, mongoIr);
      return {
        status: "success",
        dialect: request.dialect,
        queryType: spec.operation === "aggregate" ? "AGGREGATE" : "FIND",
        query: JSON.stringify(spec),
        explanation,
        tablesUsed,
        columnsUsed,
        assumptions,
        needsClarification: false,
        clarificationQuestion: null,
        confidence: 0.9,
        warnings,
        ir
      };
    }

    const query = coerceIntegerAvgForMssql(
      buildQueryForDialect(request.dialect, table.name, sqlColumns, sqlIr),
      request.dialect,
      request.schema
    );
    const explanation = buildExplanation(request, ir, table.name, columns);
    const assumptions = buildAssumptions(request, ir);
    const warnings = [
      ...(request.schema.excludedSensitiveColumns.length > 0
        ? [sensitiveColumnWarning(request)]
        : []),
      ...sqlDialectWarnings(sqlIr, request.dialect)
    ];

    return {
      status: "success",
      dialect: request.dialect,
      queryType: "SELECT",
      query,
      explanation,
      tablesUsed,
      columnsUsed,
      assumptions,
      needsClarification: false,
      clarificationQuestion: null,
      confidence: 0.9,
      warnings,
      ir
    };
  }
}

async function generateSchemaFreeResponse(
  request: GenerationRequest,
  generateFn: (r: GenerationRequest) => Promise<ProviderResponse>
): Promise<ProviderResponse> {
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
  const columns = ensureMetricColumn(schemaFreeColumns(ir), ir);
  const tablesUsed = [
    entityName,
    ...(ir.joins ?? []).map((j) => j.table).filter((t) => t !== entityName)
  ];
  const columnsUsed = referencedColumns(ir, columns);

  if (request.dialect === "mongodb") {
    const mongoIr = mongoSafeIr(unquoteStringFilters(ir));
    const spec = buildMongoSpec(mongoIr, entityName, columns);
    return {
      status: "success",
      dialect: request.dialect,
      queryType: spec.operation === "aggregate" ? "AGGREGATE" : "FIND",
      query: JSON.stringify(spec),
      explanation: buildExplanation(request, ir, entityName, columns),
      tablesUsed,
      columnsUsed,
      assumptions: buildAssumptions(request, ir),
      needsClarification: false,
      clarificationQuestion: null,
      confidence: 0.55,
      warnings: mongoWarnings(request, mongoIr),
      ir
    };
  }

  const setOpResponse = await trySetOperation(request, ir, generateFn);
  if (setOpResponse) return setOpResponse;

  const query = buildQueryForDialect(request.dialect, entityName, columns, ir);
  return {
    status: "success",
    dialect: request.dialect,
    queryType: "SELECT",
    query,
    explanation: buildExplanation(request, ir, entityName, columns),
    tablesUsed,
    columnsUsed,
    assumptions: buildAssumptions(request, ir),
    needsClarification: false,
    clarificationQuestion: null,
    confidence: 0.55,
    warnings: sqlDialectWarnings(ir, request.dialect),
    ir
  };
}

function isPresent<T>(v: T | null | undefined): v is T {
  return v !== null && v !== undefined;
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
  if (ir.metric && ir.intent !== "filter") {
    const nameCol = table.columns.find((c) => c.name.toLowerCase() === "name");
    return nameCol ? [nameCol.name, ir.metric] : [ir.metric];
  }
  return table.columns.map((c) => c.name);
}

function singularName(s: string): string {
  const l = s.toLowerCase();
  return l.endsWith("s") && l.length > 1 ? l.slice(0, -1) : l;
}

function asAlias(dialect: DialectId, alias: string): string {
  return dialect === "mysql" ? `\`${alias.replace(/`/g, "``")}\`` : alias;
}

const IDENT_REF = /^[A-Za-z_][A-Za-z0-9_$]*(\.[A-Za-z_][A-Za-z0-9_$]*)*$/;
function identSql(dialect: DialectId, ref: string): string {
  const needsQuoting = dialect === "postgresql" || dialect === "mysql";
  if (!needsQuoting || ref === "*" || !IDENT_REF.test(ref)) return ref;
  const quote = dialect === "mysql" ? "`" : '"';
  const esc = (part: string) => `${quote}${part.split(quote).join(quote + quote)}${quote}`;
  return ref.split(".").map(esc).join(".");
}

function escapeMysqlLiterals(fragment: string): string {
  let out = "";
  let inStr = false;
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i]!;
    if (inStr) {
      if (ch === "\\") {
        out += "\\\\";
        continue;
      }
      if (ch === "'") {
        if (fragment[i + 1] === "'") {
          out += "''";
          i++;
          continue;
        }
        inStr = false;
      }
      out += ch;
      continue;
    }
    if (ch === "'") inStr = true;
    out += ch;
  }
  return out;
}

export function escapeMssqlUnicodeLiterals(fragment: string): string {
  return fragment.replace(/(^|[\s(=<>!,])'((?:[^']|'')*)'/g, (whole, pre: string, inner: string) =>
    /[^\x00-\x7F]/.test(inner) ? `${pre}N'${inner}'` : whole
  );
}

function literalSafe(fragment: string, dialect: DialectId): string {
  if (dialect === "mysql") return escapeMysqlLiterals(fragment);
  if (dialect === "mssql") return escapeMssqlUnicodeLiterals(fragment);
  return fragment;
}

function joinOnSql(dialect: DialectId, on: string): string {
  return on.replace(/[A-Za-z_][A-Za-z0-9_$]*(?:\.[A-Za-z_][A-Za-z0-9_$]*)*/g, (m) =>
    identSql(dialect, m)
  );
}

function orderExprSql(dialect: DialectId, expr: string): string {
  if (dialect === "mysql" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(expr))
    return `\`${expr.replace(/`/g, "``")}\``;
  return expr;
}

function portableOrderBy(part: string, dialect?: DialectId): string {
  const m = /^(.*?)\s+(ASC|DESC)\s*$/i.exec(part.trim());
  const expr = m ? m[1]! : part.trim();
  const dir = (m?.[2] ?? "ASC").toUpperCase();
  const nullKeyDir = dir === "ASC" ? "DESC" : "ASC";
  if (dialect === "mssql") {
    return `CASE WHEN ${expr} IS NULL THEN 1 ELSE 0 END ${nullKeyDir}, ${expr} ${dir}`;
  }
  return `(${expr} IS NULL) ${nullKeyDir}, ${expr} ${dir}`;
}

function selectExpr(dialect: DialectId, col: string): string {
  const quote = dialect === "mysql" ? "`" : '"';
  const needsQuoting = dialect === "postgresql" || dialect === "mysql";
  const q = (part: string) =>
    needsQuoting ? `${quote}${part.split(quote).join(quote + quote)}${quote}` : part;
  const dot = col.indexOf(".");
  if (dot > 0) {
    const t = col.slice(0, dot);
    const c = col.slice(dot + 1);
    const base = `${q(t)}.${q(c)}`;
    if (/^(name|title|label)$/i.test(c)) return `${base} AS ${asAlias(dialect, singularName(t))}`;
    return base;
  }
  return needsQuoting ? q(col) : col;
}

function selectList(dialect: DialectId, cols: string[]): string {
  return cols.map((c) => selectExpr(dialect, c)).join(", ");
}

type QualifyTable = { name: string; columns: Array<{ name: string }> };

function qualifyColumnRef(ref: string, ownerTables: QualifyTable[]): string {
  if (!ref || ref.includes(".") || ref.includes("(") || ref === "*" || ref === "_exists") {
    return ref;
  }
  const lower = ref.toLowerCase();
  for (const t of ownerTables) {
    const col = t.columns.find((c) => c.name.toLowerCase() === lower);
    if (col) return `${t.name}.${col.name}`;
  }
  return ref;
}

function ownerTablesFor(
  entityName: string,
  joinNames: ReadonlySet<string>,
  tables: readonly QualifyTable[]
): QualifyTable[] {
  const entity = tables.find((t) => t.name.toLowerCase() === entityName.toLowerCase());
  const joined = tables.filter((t) => joinNames.has(t.name.toLowerCase()));
  return [...(entity ? [entity] : []), ...joined];
}

function joinMentionedColumns(
  question: string,
  joins: NonNullable<SemanticIR["joins"]>,
  tables: readonly QualifyTable[]
): string[] {
  const out: string[] = [];
  const lowerQ = question.toLowerCase();
  for (const j of joins) {
    const jt = tables.find((t) => t.name.toLowerCase() === j.table.toLowerCase());
    if (!jt) continue;
    const tn = singularName(jt.name);
    const tableForms = [tn, jt.name.toLowerCase()];
    for (const col of jt.columns) {
      if (col.name.length <= 2) continue;
      const cn = col.name.toLowerCase().replace(/_/g, "\\s+");
      const mentioned = tableForms.some((tf) =>
        new RegExp(`\\b${tf}'?s?\\s+${cn}s?\\b`, "i").test(lowerQ)
      );
      if (mentioned) out.push(`${jt.name}.${col.name}`);
    }
  }
  return out;
}

function qualifyIrForJoins(ir: SemanticIR, tables: readonly QualifyTable[]): SemanticIR {
  const entityName = ir.entity ?? "";
  const joinNames = new Set((ir.joins ?? []).map((j) => j.table.toLowerCase()));
  const ownerTables = ownerTablesFor(entityName, joinNames, tables);
  const qualify = (ref: string) => qualifyColumnRef(ref, ownerTables);
  const qualifyOrderExpr = (expr: string): string => {
    const parts = expr.split(/\s+/);
    const base = qualify(parts[0]!);
    return parts.length > 1 ? `${base} ${parts.slice(1).join(" ")}` : base;
  };
  return {
    ...ir,
    metric: ir.metric ? qualify(ir.metric) : ir.metric,
    filters: ir.filters.map((f) => ({ ...f, column: qualify(f.column) })),
    groupBy: ir.groupBy.map(qualify),
    having: ir.having?.map((h) => ({
      ...h,
      column:
        h.column === "count" || AGG_EXPR_COLUMN_RE.test(h.column) ? h.column : qualify(h.column)
    })),
    orderBy: ir.orderBy?.map((o) => ({ ...o, expr: qualifyOrderExpr(o.expr) })),
    windows: ir.windows?.map((w) => ({
      ...w,
      partitionBy: w.partitionBy?.map(qualify),
      orderBy: w.orderBy ? qualifyOrderExpr(w.orderBy) : w.orderBy,
      column: w.column ? qualify(w.column) : w.column
    })),
    analyticalCols: ir.analyticalCols?.map((a) => ({
      ...a,
      column: qualify(a.column),
      partitionBy: a.partitionBy?.map(qualify),
      orderBy: a.orderBy ? qualifyOrderExpr(a.orderBy) : a.orderBy
    })),
    dateTrunc: ir.dateTrunc
      ? { ...ir.dateTrunc, column: qualify(ir.dateTrunc.column) }
      : ir.dateTrunc
  };
}

function dateTruncExpr(dialect: DialectId, grain: string, column: string): string {
  const col = identSql(dialect, column);
  switch (dialect) {
    case "sqlite": {
      const fmt =
        grain === "day"
          ? "%Y-%m-%d"
          : grain === "week"
            ? "%Y-%W"
            : grain === "year"
              ? "%Y"
              : "%Y-%m";
      return `strftime('${fmt}', ${col})`;
    }
    case "mysql": {
      const fmt =
        grain === "day"
          ? "%Y-%m-%d"
          : grain === "week"
            ? "%x-%v"
            : grain === "year"
              ? "%Y"
              : "%Y-%m";
      return `DATE_FORMAT(${col}, '${fmt}')`;
    }
    case "mssql":
      return grain === "day"
        ? `CONVERT(date, ${col})`
        : `DATETRUNC('${grain === "quarter" ? "quarter" : grain}', ${col})`;
    case "oracle":
      return `TRUNC(${col}, '${
        grain === "month" ? "MM" : grain === "year" ? "YYYY" : grain === "quarter" ? "Q" : "DD"
      }')`;
    default:
      return `DATE_TRUNC('${grain}', ${col})`;
  }
}

function ensureMetricColumn(columns: string[], ir: SemanticIR): string[] {
  if (!ir.metric || columns.length === 0) return columns;
  const metricLower = ir.metric.toLowerCase();
  const metricTail = metricLower.split(".").pop()!;
  const alreadyThere = columns.some((c) => {
    const cl = c.toLowerCase();
    return cl === metricLower || (!ir.joins?.length && cl === metricTail);
  });
  if (alreadyThere) return columns;
  const needs =
    ir.intent === "top_n" ||
    ir.intent === "bottom_n" ||
    (ir.orderBy ?? []).some((o) => o.expr === ir.metric) ||
    (typeof ir.sortDirection === "string" && ir.groupBy.length === 0 && !ir.dateTrunc);
  return needs ? [...columns, ir.metric] : columns;
}

const NON_ROW_LISTING_INTENTS = new Set([
  "count",
  "aggregate",
  "group",
  "avg_min_max",
  "group_comparison",
  "distinct"
]);

function withRowIdentityColumn(
  columns: string[],
  table: { columns: Array<{ name: string }> } | undefined,
  ir: SemanticIR
): string[] {
  if (!table || ir.groupBy.length > 0 || ir.distinct === true) return columns;
  if (NON_ROW_LISTING_INTENTS.has(ir.intent)) return columns;
  const nameCol = table.columns.find((c) => c.name.toLowerCase() === "name");
  if (!nameCol || columns.includes(nameCol.name)) return columns;
  return [nameCol.name, ...columns];
}

function referencedColumns(ir: SemanticIR, selected: string[]): string[] {
  const cols = new Set(selected);
  for (const c of ir.groupBy) cols.add(c);
  if (ir.metric) cols.add(ir.metric);
  if (ir.dateTrunc) cols.add(ir.dateTrunc.column);
  for (const f of ir.filters) {
    if (f.op !== "RAW" && f.column !== "_exists") cols.add(f.column);
  }
  for (const w of ir.windows ?? []) {
    if (w.column) cols.add(w.column);
    for (const p of w.partitionBy ?? []) cols.add(p);
    if (w.orderBy) cols.add(w.orderBy);
  }
  for (const a of ir.analyticalCols ?? []) {
    cols.add(a.column);
    for (const p of a.partitionBy ?? []) cols.add(p);
    if (a.orderBy) cols.add(a.orderBy);
  }
  for (const c of ir.ctes ?? []) {
    for (const g of c.groupBy ?? []) cols.add(g);
    for (const a of c.aggs ?? []) if (a.column) cols.add(a.column);
    for (const w of c.windows ?? []) {
      if (w.column) cols.add(w.column);
      for (const p of w.partitionBy ?? []) cols.add(p);
      if (w.orderBy) cols.add(w.orderBy);
    }
    for (const f of c.innerFilters ?? []) {
      if (f.op !== "RAW" && f.column !== "_exists") cols.add(f.column);
    }
    if (c.innerDateRange) cols.add(c.innerDateRange.column);
    for (const w of c.outerWhere ?? []) cols.add(w.column);
  }
  if (ir.dateRange) cols.add(ir.dateRange.column);
  for (const h of ir.having ?? [])
    if (h.column !== "count" && !AGG_EXPR_COLUMN_RE.test(h.column)) cols.add(h.column);
  for (const o of ir.orderBy ?? []) cols.add(o.expr);
  return [...cols];
}

function mongoSafeIr(ir: SemanticIR): SemanticIR {
  const dropped = ir.filters.some((f) => f.op === "RAW" || f.column === "_exists");
  const hasCte = (ir.ctes?.length ?? 0) > 0;
  const hasAnalytical = (ir.analyticalCols?.length ?? 0) > 0;
  const hasTemporal = !!ir.dateTrunc;
  return {
    ...ir,
    filters: ir.filters.filter((f) => f.op !== "RAW" && f.column !== "_exists"),
    dateTrunc: null,
    ...(hasCte ? { ctes: [], windows: [], analyticalCols: [] } : {}),
    ...(hasAnalytical && !hasCte ? { analyticalCols: [] } : {}),
    __droppedSqlOnlyFilters: dropped || undefined,
    __hadSqlOnlyAdvanced: hasCte || hasAnalytical || undefined,
    __droppedTemporalGroup: hasTemporal || undefined
  } as SemanticIR & {
    __droppedSqlOnlyFilters?: boolean;
    __hadSqlOnlyAdvanced?: boolean;
    __droppedTemporalGroup?: boolean;
  };
}

function mongoWarnings(request: GenerationRequest, ir: SemanticIR): string[] {
  const warnings: string[] = [];
  if (request.schema.excludedSensitiveColumns.length > 0) {
    warnings.push(sensitiveColumnWarning(request));
  }
  if ((ir as SemanticIR & { __droppedSqlOnlyFilters?: boolean }).__droppedSqlOnlyFilters) {
    warnings.push(
      "Subquery/EXISTS conditions are SQL-specific and were omitted from the MongoDB spec."
    );
  }
  if ((ir.setOps?.length ?? 0) > 0) {
    warnings.push("Set operations (UNION/INTERSECT/EXCEPT) are not supported for MongoDB.");
  }
  if ((ir.windows?.length ?? 0) > 0 || (ir.caseExprs?.length ?? 0) > 0) {
    warnings.push("Window functions and CASE expressions are not supported in MongoDB specs.");
  }
  if ((ir as SemanticIR & { __hadSqlOnlyAdvanced?: boolean }).__hadSqlOnlyAdvanced) {
    warnings.push(
      "Common table expressions and analytical window expressions are not supported for MongoDB; the query was simplified to a plain collection scan."
    );
  }
  if ((ir as SemanticIR & { __droppedTemporalGroup?: boolean }).__droppedTemporalGroup) {
    warnings.push(
      "Time-based grouping (per month/year/etc.) is not supported for MongoDB; the query was simplified."
    );
  }
  return warnings;
}

function sqlDialectWarnings(ir: SemanticIR, dialect: DialectId): string[] {
  if (dialect === "mongodb") return [];
  const warnings: string[] = [];
  for (const j of ir.joins ?? []) {
    if (j.kind === "full" && (dialect === "mysql" || dialect === "sqlite")) {
      warnings.push("FULL OUTER JOIN requires MySQL >= 8.0.13 or SQLite >= 3.39 on this dialect.");
    }
    if (j.kind === "right" && dialect === "sqlite") {
      warnings.push("RIGHT JOIN requires SQLite >= 3.39 on this dialect.");
    }
  }
  for (const op of ir.setOps ?? []) {
    const note = setOpVersionNote(op, dialect);
    if (note) warnings.push(note);
  }
  return warnings;
}

function findTopLevelOrderBy(sql: string): number {
  const lower = sql.toLowerCase();
  const re = /\border\s+by\b/g;
  let m: RegExpExecArray | null;
  let found = -1;
  while ((m = re.exec(lower)) !== null) {
    let depth = 0;
    for (let i = 0; i < m.index; i++) {
      const ch = sql[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
    }
    if (depth === 0) found = m.index;
  }
  return found;
}

function stripSetOpTailClauses(sql: string): string {
  let q = sql.trim();
  const topMatch = q.match(/\bSELECT\s+((?:ALL|DISTINCT)\s+)?TOP\s+\d+\s+/i);
  const firstParen = q.indexOf("(");
  if (topMatch && (firstParen === -1 || topMatch.index! < firstParen)) {
    q =
      q.slice(0, topMatch.index) +
      "SELECT " +
      (topMatch[1] ?? "") +
      q.slice(topMatch.index! + topMatch[0].length);
  }
  for (;;) {
    const lim = q.match(
      /\s+(?:limit\s+\d+(?:\s+offset\s+\d+)?|offset\s+\d+(?:\s+rows)?|fetch\s+(?:next|first)\s+\d+\s+rows\s+only)\s*$/i
    );
    if (lim) {
      q = q.slice(0, q.length - lim[0].length);
      continue;
    }
    const idx = findTopLevelOrderBy(q);
    if (idx < 0) break;
    q = q.slice(0, idx).trimEnd();
  }
  return q;
}

function splitSetOperation(question: string, op: string): [string, string] | null {
  const re = new RegExp(`\\b${op.toLowerCase()}\\b`, "i");
  const idx = question.search(re);
  if (idx < 0) return null;
  const left = question
    .slice(0, idx)
    .trim()
    .replace(/[?.!\s]+$/, "");
  const right = question
    .slice(idx + op.length)
    .trim()
    .replace(/^[?.!\s]+/, "");
  if (!left || !right) return null;
  return [left, right];
}

async function trySetOperation(
  request: GenerationRequest,
  ir: SemanticIR,
  generateFn: (r: GenerationRequest) => Promise<ProviderResponse>
): Promise<ProviderResponse | null> {
  const op = ir.setOps?.[0];
  if (!op || request.dialect === "mongodb" || request.priorIr) return null;
  const distinctOps = new Set(
    (request.question.match(/\b(union|intersect|except)\b/gi) ?? []).map((o) => o.toLowerCase())
  );
  if (distinctOps.size > 1) {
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
        "The question combines different set operations (UNION/INTERSECT/EXCEPT), which have ambiguous precedence. Please split it into separate queries or specify the order explicitly.",
      confidence: null,
      warnings: [],
      ir
    };
  }
  const parts = splitSetOperation(request.question, op);
  if (!parts) return null;
  const responses = await Promise.all(
    parts.map((q) => generateFn({ ...request, question: q, priorIr: null }))
  );
  const clarification = responses.find((r) => r.status === "needs_clarification");
  if (clarification) return clarification;
  if (responses.some((r) => r.status !== "success" || !r.query)) return null;
  const queries = responses.map((r) => r.query!);
  if (new Set(queries).size === 1) {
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
        "The two sides of the set operation produced identical queries — I couldn't determine what differentiates them. Please specify the column or condition that distinguishes each side (for example, a status or department filter).",
      confidence: null,
      warnings: [],
      ir
    };
  }
  const first = responses[0]!;
  const warnings = [...new Set(responses.flatMap((r) => r.warnings))];
  const versionNote = setOpVersionNote(op, request.dialect);
  if (versionNote) warnings.push(versionNote);
  return {
    ...first,
    query: queries.map(stripSetOpTailClauses).join(` ${setOpKeyword(op, request.dialect)} `),
    tablesUsed: [...new Set(responses.flatMap((r) => r.tablesUsed))],
    columnsUsed: [...new Set(responses.flatMap((r) => r.columnsUsed))],
    assumptions: [...new Set(responses.flatMap((r) => r.assumptions))],
    warnings,
    ir
  };
}

function filterClause(
  f: { column: string; op: string; value: string },
  dialect: DialectId
): string {
  if (f.op !== "RAW") {
    return literalSafe(`${identSql(dialect, f.column)} ${f.op} ${f.value}`, dialect);
  }
  return literalSafe(
    f.value.replace(/'(\d{4}-\d{2}-\d{2})'/g, (_m, d: string) => dateLit(d, dialect)),
    dialect
  );
}

function hasAdvancedPlan(ir: SemanticIR): boolean {
  return (
    (ir.joins?.length ?? 0) > 0 ||
    (ir.orderBy?.length ?? 0) > 0 ||
    isPresent(ir.offset) ||
    (ir.windows?.length ?? 0) > 0 ||
    (ir.caseExprs?.length ?? 0) > 0 ||
    (ir.subqueries?.length ?? 0) > 0 ||
    isPresent(ir.dateRange) ||
    (ir.having?.length ?? 0) > 0 ||
    ir.filters.length > 0 ||
    (ir.groupBy.length > 0 &&
      ["group", "avg_min_max", "group_comparison", "count", "top_n", "bottom_n"].includes(
        ir.intent
      )) ||
    !!ir.dateTrunc ||
    (ir.setOps?.length ?? 0) > 0 ||
    (ir.ctes?.length ?? 0) > 0 ||
    (ir.analyticalCols?.length ?? 0) > 0
  );
}

function todayExpr(dialect: DialectId): string {
  switch (dialect) {
    case "mysql":
      return "CURDATE()";
    case "sqlite":
      return "date('now')";
    case "oracle":
      return "TRUNC(SYSDATE)";
    case "mssql":
      return "CAST(GETDATE() AS date)";
    default:
      return "CURRENT_DATE";
  }
}

function monthStartExpr(dialect: DialectId): string {
  switch (dialect) {
    case "mysql":
      return "DATE_FORMAT(CURDATE(), '%Y-%m-01')";
    case "sqlite":
      return "date('now','start of month')";
    case "oracle":
      return "TRUNC(SYSDATE,'MM')";
    case "mssql":
      return "DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)";
    default:
      return "date_trunc('month', CURRENT_DATE)";
  }
}

function daysAgoExpr(days: number, dialect: DialectId): string {
  switch (dialect) {
    case "mysql":
      return `CURDATE() - INTERVAL ${days} DAY`;
    case "sqlite":
      return `date('now','-${days} days')`;
    case "oracle":
      return `SYSDATE - ${days}`;
    case "mssql":
      return `DATEADD(day, -${days}, CAST(GETDATE() AS date))`;
    default:
      return `CURRENT_DATE - INTERVAL '${days} days'`;
  }
}

function dateLit(value: string, dialect: DialectId): string {
  return dialect === "oracle" ? `DATE '${value}'` : `'${value}'`;
}

function dateRangeClause(dr: NonNullable<SemanticIR["dateRange"]>, dialect: DialectId): string {
  const col = dr.column;
  const kind = dr.kind ?? (dr.from && dr.to ? "year" : dr.from ? "after_year" : "before_year");
  switch (kind) {
    case "year":
    case "month":
      return `${col} >= ${dateLit(dr.from!, dialect)} AND ${col} <= ${dateLit(dr.to!, dialect)}`;
    case "before_year":
      return `${col} < ${dateLit(dr.to ?? dr.from!, dialect)}`;
    case "after_year":
      return `${col} >= ${dateLit(dr.from!, dialect)}`;
    case "current_month":
      return `${col} >= ${monthStartExpr(dialect)}`;
    case "past_days":
      return `${col} >= ${daysAgoExpr(dr.days ?? 30, dialect)}`;
    case "today":
      return `${col} >= ${todayExpr(dialect)}`;
    case "yesterday":
      return `${col} >= ${daysAgoExpr(1, dialect)} AND ${col} < ${todayExpr(dialect)}`;
    default:
      return dr.from ? `${col} >= ${dateLit(dr.from, dialect)}` : `${col} IS NOT NULL`;
  }
}

function overClauseFrom(
  dialect: DialectId,
  partitionBy: string[] | undefined,
  orderBy: string | null | undefined
): string {
  const over: string[] = [];
  if (partitionBy && partitionBy.length > 0) {
    over.push(`PARTITION BY ${partitionBy.map((p) => identSql(dialect, p)).join(", ")}`);
  }
  if (orderBy) {
    over.push(
      `ORDER BY ${orderBy
        .split(",")
        .map((p) => portableOrderBy(p, dialect))
        .join(", ")}`
    );
  }
  return over.join(" ");
}

function frameClause(frame: NonNullable<SemanticIR["windows"]>[number]["frame"]): string | null {
  if (!frame) return null;
  if (frame === "unbounded_both") return "ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING";
  const n = Math.max(1, frame.preceding);
  if (n <= 1) return "ROWS BETWEEN CURRENT ROW AND CURRENT ROW";
  return `ROWS BETWEEN ${n - 1} PRECEDING AND CURRENT ROW`;
}

function windowExpr(
  w: NonNullable<SemanticIR["windows"]>[number],
  ir: SemanticIR,
  idx: number,
  dialect: DialectId,
  fallbackColumn?: string
): string {
  const noArg =
    w.fn === "ROW_NUMBER" ||
    w.fn === "RANK" ||
    w.fn === "DENSE_RANK" ||
    w.fn === "PERCENT_RANK" ||
    w.fn === "CUME_DIST";
  let arg = noArg
    ? ""
    : w.fn === "NTILE"
      ? String(w.offset ?? 4)
      : identSql(
          dialect,
          w.column ?? ir.metric ?? (w.fn === "SUM" ? "1" : (fallbackColumn ?? "id"))
        );
  if ((w.fn === "LAG" || w.fn === "LEAD") && w.offset && w.offset > 0) {
    arg = `${arg}, ${w.offset}`;
  }
  const over: string[] = [];
  const ord = w.orderBy ?? ir.metric ?? ir.groupBy[0] ?? null;
  const overInner = overClauseFrom(dialect, w.partitionBy, ord);
  if (overInner) over.push(overInner);
  const frame = frameClause(w.frame);
  if (frame) {
    over.push(frame);
  } else if ((w.fn === "SUM" || w.fn === "AVG") && ord) {
    over.push("ROWS UNBOUNDED PRECEDING");
  }
  const alias = w.alias ?? `${w.fn.toLowerCase()}_${idx + 1}`;
  return `${w.fn}(${arg}) OVER (${over.join(" ")}) AS ${asAlias(dialect, alias)}`;
}

function analyticalExpr(
  a: NonNullable<SemanticIR["analyticalCols"]>[number],
  dialect: DialectId
): string {
  const overInner = overClauseFrom(dialect, a.partitionBy, a.orderBy);
  const over = overInner ? `(${overInner})` : "()";
  const col = identSql(dialect, a.column);
  let expr: string;
  switch (a.kind) {
    case "pct_of_total":
      expr = `${col} * 100.0 / NULLIF(SUM(${col}) OVER ${over}, 0)`;
      break;
    case "running_share": {
      const ord = a.orderBy
        ? `ORDER BY ${a.orderBy
            .split(",")
            .map((p) => portableOrderBy(p, dialect))
            .join(", ")} ROWS UNBOUNDED PRECEDING`
        : "";
      const p = [
        a.partitionBy?.length
          ? `PARTITION BY ${a.partitionBy.map((x) => identSql(dialect, x)).join(", ")}`
          : "",
        ord
      ]
        .filter(Boolean)
        .join(" ");
      expr = `${col} / NULLIF(SUM(${col}) OVER (${p}), 0)`;
      break;
    }
    case "diff_next":
      expr = `${col} - LEAD(${col}) OVER ${over}`;
      break;
    case "diff_prev":
    default:
      expr = `${col} - LAG(${col}) OVER ${over}`;
      break;
  }
  return `${expr} AS ${asAlias(dialect, a.alias)}`;
}

function buildAdvancedQuery(
  dialect: DialectId,
  tableName: string,
  columns: string[],
  ir: SemanticIR
): string {
  const grouped =
    (ir.groupBy.length > 0 || !!ir.dateTrunc) &&
    (ir.intent === "group" ||
      ir.intent === "avg_min_max" ||
      ir.intent === "group_comparison" ||
      ir.intent === "count" ||
      ir.intent === "top_n" ||
      ir.intent === "bottom_n");
  const caseSql =
    ir.caseExprs && ir.caseExprs.length > 0
      ? literalSafe(
          `CASE ${ir.caseExprs.map((c) => `WHEN ${c.condition} THEN '${c.thenValue}'`).join(" ")} ELSE 'other' END`,
          dialect
        )
      : null;
  const exprs: string[] = [];
  let aggAlias: string | null = null;
  let aggExprSql: string | null = null;

  if (grouped) {
    if (ir.dateTrunc) {
      exprs.push(
        `${dateTruncExpr(dialect, ir.dateTrunc.grain, ir.dateTrunc.column)} AS ${asAlias(dialect, ir.dateTrunc.grain)}`
      );
    }
    exprs.push(
      ...ir.groupBy
        .filter((g) => !(g === "category" && ir.caseExprs?.length))
        .map((g) => selectExpr(dialect, g))
    );
    const fn =
      ir.aggFn ??
      (ir.intent === "group_comparison" || ir.intent === "count"
        ? "COUNT"
        : ir.metric
          ? "SUM"
          : "COUNT");
    const metricBase = ir.metric?.split(".").pop() ?? ir.metric ?? "value";
    aggExprSql =
      fn === "COUNT" && !ir.metric
        ? "COUNT(*)"
        : `${fn}(${ir.metric ? identSql(dialect, ir.metric) : "*"})`;
    aggAlias = fn === "COUNT" && !ir.metric ? "count" : `${fn.toLowerCase()}_${metricBase}`;
    exprs.push(`${aggExprSql} AS ${asAlias(dialect, aggAlias ?? "count")}`);
    for (const extra of ir.extraAggs ?? []) {
      const arg =
        extra.column === "*"
          ? "*"
          : extra.column
            ? identSql(dialect, extra.column)
            : extra.fn === "COUNT"
              ? "*"
              : ir.metric
                ? identSql(dialect, ir.metric)
                : "*";
      exprs.push(`${extra.fn}(${arg}) AS ${asAlias(dialect, extra.alias)}`);
    }
  } else if (ir.intent === "count") {
    exprs.push(`COUNT(*) AS ${asAlias(dialect, "count")}`);
    aggAlias = "count";
    aggExprSql = "COUNT(*)";
  } else if (ir.intent === "avg_min_max" && ir.metric) {
    const fn = ir.aggFn ?? "AVG";
    const metricBase = ir.metric.split(".").pop() ?? ir.metric;
    aggAlias = `${fn.toLowerCase()}_${metricBase}`;
    aggExprSql = `${fn}(${identSql(dialect, ir.metric)})`;
    exprs.push(`${aggExprSql} AS ${asAlias(dialect, aggAlias ?? "count")}`);
    for (const extra of ir.extraAggs ?? []) {
      exprs.push(
        `${extra.fn}(${identSql(dialect, ir.metric)}) AS ${asAlias(dialect, extra.alias)}`
      );
    }
  } else if (ir.intent === "aggregate" && ir.metric) {
    const fn = ir.aggFn ?? "SUM";
    const metricBase = ir.metric.split(".").pop() ?? ir.metric;
    aggAlias = fn === "COUNT" ? "count" : `${fn.toLowerCase()}_${metricBase}`;
    aggExprSql = `${fn}(${identSql(dialect, ir.metric)})`;
    exprs.push(`${aggExprSql} AS ${asAlias(dialect, aggAlias ?? "count")}`);
    for (const extra of ir.extraAggs ?? []) {
      exprs.push(
        `${extra.fn}(${identSql(dialect, ir.metric)}) AS ${asAlias(dialect, extra.alias)}`
      );
    }
  } else {
    if (columns.length > 0) exprs.push(selectList(dialect, columns));
    else if (ir.groupBy.length > 0)
      exprs.push(ir.groupBy.map((g) => selectExpr(dialect, g)).join(", "));
    else exprs.push("*");
  }

  (ir.windows ?? []).forEach((w, i) => exprs.push(windowExpr(w, ir, i, dialect, columns[0])));

  if (!grouped) {
    for (const a of ir.analyticalCols ?? []) {
      exprs.push(analyticalExpr(a, dialect));
    }
  }

  if (caseSql) {
    exprs.push(`${caseSql} AS ${asAlias(dialect, "category")}`);
  }

  const limit = ir.limit ?? (grouped ? 100 : ir.intent === "count" ? null : 1000);
  const offset = ir.offset ?? null;
  const distinct =
    !grouped && (ir.intent === "distinct" || ir.distinct === true) ? "DISTINCT " : "";

  let selectKeyword = "SELECT ";
  if (dialect === "mssql" && offset === null && limit !== null) {
    selectKeyword += `TOP ${limit} `;
  }
  let sql = `${selectKeyword}${distinct}${exprs.join(", ")} FROM ${identSql(dialect, tableName)}`;

  for (const j of ir.joins ?? []) {
    const kw = j.kind === "inner" ? "JOIN" : `${j.kind.toUpperCase()} JOIN`;
    sql += ` ${kw} ${identSql(dialect, j.table)} ON ${joinOnSql(dialect, j.on)}`;
  }

  const clauses = ir.filters.map((f) => filterClause(f, dialect));
  if (ir.dateRange) clauses.push(dateRangeClause(ir.dateRange, dialect));
  if (clauses.length > 0) sql += ` WHERE ${clauses.join(" AND ")}`;

  if (grouped) {
    const groupExprs = [
      ...(ir.dateTrunc ? [dateTruncExpr(dialect, ir.dateTrunc.grain, ir.dateTrunc.column)] : []),
      ...ir.groupBy.map((g) => (g === "category" && caseSql ? caseSql : identSql(dialect, g)))
    ];
    sql += ` GROUP BY ${groupExprs.join(", ")}`;
  }

  if (ir.having && ir.having.length > 0) {
    const havingExpr = (h: { column: string; op: string; value: string }) =>
      literalSafe(
        `${AGG_EXPR_COLUMN_RE.test(h.column) ? h.column : h.column === "count" ? (aggExprSql ?? "COUNT(*)") : identSql(dialect, h.column)} ${h.op} ${h.value}`,
        dialect
      );
    sql += ` HAVING ${ir.having.map(havingExpr).join(" AND ")}`;
  }

  const orderParts: string[] = [];
  if (ir.orderBy && ir.orderBy.length > 0) {
    for (const o of ir.orderBy) {
      orderParts.push(
        portableOrderBy(
          `${orderExprSql(dialect, o.expr)} ${o.direction === "desc" ? "DESC" : "ASC"}`,
          dialect
        )
      );
    }
  } else if (grouped && aggAlias) {
    orderParts.push(
      `${asAlias(dialect, aggAlias)} ${ir.sortDirection === "ascending" ? "ASC" : "DESC"}`
    );
  } else if (ir.metric && (ir.intent === "top_n" || ir.intent === "bottom_n")) {
    orderParts.push(
      portableOrderBy(
        `${orderExprSql(dialect, ir.metric)} ${ir.sortDirection === "descending" ? "DESC" : "ASC"}`,
        dialect
      )
    );
  } else if (ir.metric && ir.sortDirection) {
    orderParts.push(
      portableOrderBy(
        `${orderExprSql(dialect, ir.metric)} ${ir.sortDirection === "descending" ? "DESC" : "ASC"}`,
        dialect
      )
    );
  }
  const hasOrderBy = orderParts.length > 0;
  if (hasOrderBy) sql += ` ORDER BY ${orderParts.join(", ")}`;

  sql = appendLimitOffset(sql, dialect, limit, offset, hasOrderBy);
  return sql;
}

function appendLimitOffset(
  sql: string,
  dialect: DialectId,
  limit: number | null,
  offset: number | null,
  hasOrderBy: boolean
): string {
  if (dialect === "mssql") {
    if (offset !== null) {
      if (!hasOrderBy) sql += " ORDER BY (SELECT NULL)";
      sql += ` OFFSET ${offset} ROWS FETCH NEXT ${limit ?? 1000} ROWS ONLY`;
    }
    return sql;
  }
  if (dialect === "oracle") {
    if (offset !== null) sql += ` OFFSET ${offset} ROWS`;
    if (limit !== null) sql += ` FETCH NEXT ${limit} ROWS ONLY`;
    return sql;
  }
  if (limit !== null) sql += ` LIMIT ${limit}`;
  if (offset !== null) sql += ` OFFSET ${offset}`;
  return sql;
}

/* eslint-disable no-restricted-syntax */
function buildCteInnerSql(
  dialect: DialectId,
  cte: NonNullable<SemanticIR["ctes"]>[number],
  ir: SemanticIR
): string {
  if (cte.kind === "group_lookup") {
    const groupCols = cte.groupBy ?? [];
    const parts = [
      ...groupCols.map((g) => selectExpr(dialect, g)),
      ...(cte.aggs ?? []).map(
        (a) =>
          `${a.fn}(${a.column && a.column !== "*" ? identSql(dialect, a.column) : "*"}) AS ${asAlias(dialect, a.alias)}`
      )
    ];
    return `SELECT ${parts.join(", ")} FROM ${identSql(dialect, cte.table)} GROUP BY ${groupCols.map((g) => identSql(dialect, g)).join(", ")}`;
  }
  const exprs = ["*"];
  (cte.windows ?? []).forEach((w, i) => exprs.push(windowExpr(w, ir, i, dialect)));
  let inner = `SELECT ${exprs.join(", ")} FROM ${identSql(dialect, cte.table)}`;
  const clauses = (cte.innerFilters ?? []).map((f) => filterClause(f, dialect));
  if (cte.innerDateRange) clauses.push(dateRangeClause(cte.innerDateRange, dialect));
  if (clauses.length > 0) inner += ` WHERE ${clauses.join(" AND ")}`;
  return inner;
}

function buildRankedCteQuery(
  dialect: DialectId,
  columns: string[],
  ir: SemanticIR,
  cte: NonNullable<SemanticIR["ctes"]>[number]
): string {
  const inner = buildCteInnerSql(dialect, cte, ir);
  const outerCols =
    columns.length > 0
      ? [...new Set(columns.map((c) => c.split(".").pop()!))]
          .map((c) => selectExpr(dialect, c))
          .join(", ")
      : "*";
  let outer = `SELECT ${outerCols} FROM ${identSql(dialect, cte.name)}`;
  const wheres = (cte.outerWhere ?? []).map((w) =>
    literalSafe(`${identSql(dialect, w.column)} ${w.op} ${w.value}`, dialect)
  );
  if (wheres.length > 0) outer += ` WHERE ${wheres.join(" AND ")}`;
  if (ir.orderBy && ir.orderBy.length > 0) {
    outer += ` ORDER BY ${ir.orderBy
      .map((o) =>
        portableOrderBy(
          `${orderExprSql(dialect, o.expr)} ${o.direction === "desc" ? "DESC" : "ASC"}`,
          dialect
        )
      )
      .join(", ")}`;
  }
  return `WITH ${identSql(dialect, cte.name)} AS (${inner}) ${outer}`;
}

function buildQueryForDialect(
  dialect: DialectId,
  tableName: string,
  columns: string[],
  ir: SemanticIR
): string {
  const ctes = ir.ctes ?? [];
  if (ctes.length > 0) {
    const ranked = ctes.find((c) => c.kind === "ranked_rows");
    if (ranked) {
      return buildRankedCteQuery(dialect, columns, ir, ranked);
    }
    const withClause = ctes
      .map((c) => `${c.name} AS (${buildCteInnerSql(dialect, c, ir)})`)
      .join(", ");
    const ir2: SemanticIR = {
      ...ir,
      ctes: [],
      joins: [
        ...(ir.joins ?? []),
        ...ctes
          .filter((c) => c.kind === "group_lookup" && c.joinOn)
          .map((c) => ({ table: c.name, kind: "inner" as const, on: c.joinOn! }))
      ],
      filters: [
        ...ir.filters,
        ...ctes.flatMap((c) =>
          (c.outerWhere ?? []).map((w) => ({ column: w.column, op: w.op, value: w.value }))
        )
      ]
    };
    return `WITH ${withClause} ${buildQueryForDialect(dialect, tableName, columns, ir2)}`;
  }

  if (hasAdvancedPlan(ir)) {
    return buildAdvancedQuery(dialect, tableName, columns, ir);
  }

  if (ir.intent === "count") {
    return `SELECT COUNT(*) AS count FROM ${identSql(dialect, tableName)}`;
  }

  if (
    (ir.intent === "avg_min_max" || ir.intent === "group_comparison") &&
    ir.groupBy.length > 0 &&
    ir.metric
  ) {
    const groupCols = ir.groupBy.map((g) => identSql(dialect, g)).join(", ");
    const aggFn = ir.aggFn ?? (ir.intent === "avg_min_max" ? "AVG" : "COUNT");
    const aggExpr = aggFn === "COUNT" ? "COUNT(*)" : `${aggFn}(${identSql(dialect, ir.metric)})`;
    const alias = aggFn === "COUNT" ? "count" : `${aggFn.toLowerCase()}_${ir.metric}`;
    const sql = `SELECT ${groupCols}, ${aggExpr} AS ${alias} FROM ${identSql(dialect, tableName)} GROUP BY ${groupCols} ORDER BY ${alias} DESC`;
    return appendLimitOffset(sql, dialect, 100, null, true);
  }

  if (ir.intent === "avg_min_max" && ir.metric) {
    const fn = ir.aggFn ?? "AVG";
    const metricBase = ir.metric.split(".").pop() ?? ir.metric;
    const exprs = [`${fn}(${identSql(dialect, ir.metric)}) AS ${fn.toLowerCase()}_${metricBase}`];
    for (const extra of ir.extraAggs ?? []) {
      exprs.push(
        `${extra.fn}(${identSql(dialect, ir.metric)}) AS ${asAlias(dialect, extra.alias)}`
      );
    }
    const sql = `SELECT ${exprs.join(", ")} FROM ${identSql(dialect, tableName)}`;
    return appendLimitOffset(sql, dialect, null, null, false);
  }

  if (ir.intent === "aggregate" && ir.metric) {
    const fn = ir.aggFn ?? "SUM";
    const metricBase = ir.metric.split(".").pop() ?? ir.metric;
    const alias = fn === "COUNT" ? "count" : `${fn.toLowerCase()}_${metricBase}`;
    const exprs = [`${fn}(${identSql(dialect, ir.metric)}) AS ${alias}`];
    for (const extra of ir.extraAggs ?? []) {
      exprs.push(
        `${extra.fn}(${identSql(dialect, ir.metric)}) AS ${asAlias(dialect, extra.alias)}`
      );
    }
    const sql = `SELECT ${exprs.join(", ")} FROM ${identSql(dialect, tableName)}`;
    return appendLimitOffset(sql, dialect, null, null, false);
  }

  const limit = ir.limit ?? (ir.intent === "top_n" || ir.intent === "bottom_n" ? 10 : 1000);
  const useTop = dialect === "mssql" && (ir.offset ?? null) === null;

  if (ir.intent === "distinct") {
    const cols = columns.length > 0 ? columns.map((c) => identSql(dialect, c)).join(", ") : "*";
    const sql = `SELECT DISTINCT ${useTop ? `TOP ${limit} ` : ""}${cols} FROM ${identSql(dialect, tableName)}`;
    return appendLimitOffset(sql, dialect, useTop ? null : limit, ir.offset ?? null, false);
  }

  const selectCols = selectList(dialect, columns);
  let sql = `SELECT ${useTop ? `TOP ${limit} ` : ""}${selectCols} FROM ${identSql(dialect, tableName)}`;

  if (ir.filters.length > 0) {
    const clauses = ir.filters.map((f) => filterClause(f, dialect));
    sql += ` WHERE ${clauses.join(" AND ")}`;
  }

  if (ir.orderBy && ir.orderBy.length > 0) {
    sql += ` ORDER BY ${ir.orderBy
      .map((o) =>
        portableOrderBy(
          `${orderExprSql(dialect, o.expr)} ${o.direction === "desc" ? "DESC" : "ASC"}`,
          dialect
        )
      )
      .join(", ")}`;
  } else if (ir.metric && (ir.intent === "top_n" || ir.intent === "bottom_n")) {
    sql += ` ORDER BY ${portableOrderBy(
      `${orderExprSql(dialect, ir.metric)} ${ir.sortDirection === "descending" ? "DESC" : "ASC"}`,
      dialect
    )}`;
  }

  const hasOrder = /\bORDER BY\b/i.test(sql);
  return appendLimitOffset(sql, dialect, useTop ? null : limit, ir.offset ?? null, hasOrder);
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

const MONGO_ACCUM_OPS: Record<string, string> = {
  SUM: "$sum",
  AVG: "$avg",
  MIN: "$min",
  MAX: "$max"
};

function parseJoinOn(
  on: string,
  entity: string
): { localField: string; foreignField: string } | null {
  const m = on.match(/([A-Za-z_]\w*)\.([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\.([A-Za-z_]\w*)/);
  if (!m) return null;
  const [, t1, c1, t2, c2] = m;
  const ent = entity.toLowerCase();
  if (t1!.toLowerCase() === ent) return { localField: c1!, foreignField: c2! };
  if (t2!.toLowerCase() === ent) return { localField: c2!, foreignField: c1! };
  return { localField: c1!, foreignField: c2! };
}

function mongoSortKey(
  expr: string,
  isGrouped: boolean,
  groupBy: string[],
  aggAlias: string | null
): string {
  if (expr === "count" || (aggAlias && expr === aggAlias)) return aggAlias ?? "count";
  if (isGrouped && groupBy.includes(expr)) return "_id";
  return expr;
}

function mongoHavingField(
  column: string,
  ir: SemanticIR,
  aggAlias: string | null,
  isGrouped: boolean
): string {
  if (column === "count") return aggAlias ?? "count";
  const m = column.match(/^(SUM|AVG|MIN|MAX|COUNT)\s*\(\s*([a-z_.*]+)\s*\)/i);
  if (m) {
    const fn = m[1]!.toUpperCase();
    const colBase = m[2]!.split(".").pop() ?? m[2]!;
    const alias =
      fn === "COUNT" && (colBase === "*" || !colBase) ? "count" : `${fn.toLowerCase()}_${colBase}`;
    const extra = ir.extraAggs?.find((e) => e.alias === alias);
    if (extra) return extra.alias;
    if (aggAlias && alias === aggAlias) return aggAlias;
    return alias;
  }
  return mongoSortKey(column, isGrouped, ir.groupBy, aggAlias);
}

function buildMongoSpec(ir: SemanticIR, collection: string, columns: string[]): MongoQuerySpec {
  const filter =
    ir.filters.length > 0
      ? Object.fromEntries(
          ir.filters
            .filter((f) => f.op !== "RAW" && f.column !== "_exists")
            .map((f) => [
              f.column,
              f.op === "IS NOT NULL"
                ? { $ne: null }
                : f.op === "IS NULL"
                  ? { $eq: null }
                  : { [MONGO_OP_MAP[f.op] ?? "$eq"]: coerceMongoValue(f.value) }
            ])
        )
      : undefined;
  const hasFilter = filter !== undefined && filter !== null && Object.keys(filter).length > 0;

  const isGrouped =
    ir.groupBy.length > 0 &&
    (ir.intent === "avg_min_max" ||
      ir.intent === "group_comparison" ||
      ir.intent === "group" ||
      ir.intent === "count" ||
      ir.intent === "top_n" ||
      ir.intent === "bottom_n");
  const hasJoins = (ir.joins?.length ?? 0) > 0;
  const hasHaving = (ir.having?.length ?? 0) > 0;

  const lookupStages = (ir.joins ?? [])
    .map((j) => {
      const parsed = parseJoinOn(j.on, collection);
      if (!parsed) return [];
      const stages: Array<Record<string, unknown>> = [
        {
          $lookup: {
            from: j.table,
            localField: parsed.localField,
            foreignField: parsed.foreignField,
            as: j.table
          }
        }
      ];
      if (j.kind === "inner") {
        stages.push({ $unwind: `$${j.table}` });
      } else {
        stages.push({ $unwind: { path: `$${j.table}`, preserveNullAndEmptyArrays: true } });
      }
      return stages;
    })
    .flat();

  const isScalarAggregate =
    (ir.intent === "aggregate" || ir.intent === "avg_min_max") &&
    Boolean(ir.metric) &&
    ir.groupBy.length === 0;
  const isDistinct = ir.intent === "distinct" || ir.distinct === true;
  if (
    ir.intent === "count" ||
    isGrouped ||
    hasJoins ||
    hasHaving ||
    isScalarAggregate ||
    isDistinct
  ) {
    const pipeline: Array<Record<string, unknown>> = [];
    if (hasFilter) pipeline.push({ $match: filter });
    pipeline.push(...lookupStages);

    if (ir.intent === "count" && !isGrouped) {
      pipeline.push({ $count: "count" });
      return { operation: "aggregate", collection, pipeline };
    }

    if (isDistinct) {
      const dcols = columns.length > 0 ? columns : ir.groupBy;
      if (dcols.length === 1) {
        pipeline.push({ $group: { _id: `$${dcols[0]}` } });
        pipeline.push({ $project: { _id: 0, [dcols[0]!]: "$_id" } });
      } else if (dcols.length > 1) {
        pipeline.push({
          $group: { _id: Object.fromEntries(dcols.map((c) => [c, `$${c}`])) }
        });
        const proj: Record<string, unknown> = { _id: 0 };
        for (const c of dcols) proj[c] = `$_id.${c}`;
        pipeline.push({ $project: proj });
      } else {
        pipeline.push({ $group: { _id: null } }, { $project: { _id: 0 } });
      }
      if (ir.orderBy && ir.orderBy.length > 0) {
        pipeline.push({
          $sort: Object.fromEntries(
            ir.orderBy.map((o) => [o.expr.split(".").pop()!, o.direction === "desc" ? -1 : 1])
          )
        });
      }
      if (ir.offset !== null && ir.offset !== undefined) pipeline.push({ $skip: ir.offset });
      pipeline.push({ $limit: ir.limit ?? 100 });
      return { operation: "aggregate", collection, pipeline };
    }

    const groupExpr =
      ir.groupBy.length === 0
        ? null
        : ir.groupBy.length === 1
          ? `$${ir.groupBy[0]}`
          : Object.fromEntries(ir.groupBy.map((c) => [c, `$${c}`]));
    const fn =
      ir.aggFn ??
      (ir.intent === "group_comparison" || ir.intent === "count"
        ? "COUNT"
        : ir.metric
          ? "SUM"
          : "COUNT");
    const metricBase = ir.metric?.split(".").pop() ?? ir.metric ?? "value";
    const aggAlias = fn === "COUNT" ? "count" : `${fn.toLowerCase()}_${metricBase}`;
    const accum: Record<string, unknown> =
      fn === "COUNT"
        ? { [aggAlias]: { $sum: 1 } }
        : {
            [aggAlias]: {
              [MONGO_ACCUM_OPS[fn] ?? "$sum"]: `$${ir.metric ?? ir.groupBy[0]}`
            }
          };
    for (const extra of ir.extraAggs ?? []) {
      accum[extra.alias] =
        extra.fn === "COUNT"
          ? { $sum: 1 }
          : {
              [MONGO_ACCUM_OPS[extra.fn] ?? "$sum"]:
                `$${extra.column ?? ir.metric ?? ir.groupBy[0]}`
            };
    }
    pipeline.push({ $group: { _id: groupExpr, ...accum } });

    for (const h of ir.having ?? []) {
      const field = mongoHavingField(h.column, ir, aggAlias, isGrouped);
      pipeline.push({
        $match: { [field]: { [MONGO_OP_MAP[h.op] ?? "$eq"]: coerceMongoValue(h.value) } }
      });
    }

    const sortDoc =
      ir.orderBy && ir.orderBy.length > 0
        ? Object.fromEntries(
            ir.orderBy.map((o) => [
              mongoSortKey(o.expr, isGrouped, ir.groupBy, aggAlias),
              o.direction === "desc" ? -1 : 1
            ])
          )
        : { [aggAlias]: -1 };
    pipeline.push({ $sort: sortDoc });
    if (ir.offset !== null && ir.offset !== undefined) pipeline.push({ $skip: ir.offset });
    pipeline.push({ $limit: ir.limit ?? 100 });
    return { operation: "aggregate", collection, pipeline };
  }

  const filterColSet = new Set(
    ir.filters.map((f) => f.column.toLowerCase().split(".").pop() ?? f.column.toLowerCase())
  );
  const metricCol = ir.metric?.toLowerCase().split(".").pop();
  const hasDisplayCol = columns.some((c) => {
    const b = c.toLowerCase();
    return b !== metricCol && !filterColSet.has(b);
  });
  const projection =
    hasDisplayCol && columns.length > 0
      ? Object.fromEntries(columns.map((c) => [c, 1]))
      : undefined;
  const sort =
    ir.orderBy && ir.orderBy.length > 0
      ? Object.fromEntries(
          ir.orderBy.map((o) => [o.expr.split(".").pop()!, o.direction === "desc" ? -1 : 1])
        )
      : ir.metric && (ir.intent === "top_n" || ir.intent === "bottom_n")
        ? { [ir.metric.split(".").pop()!]: ir.sortDirection === "descending" ? -1 : 1 }
        : undefined;
  const limit = ir.limit ?? (ir.intent === "top_n" || ir.intent === "bottom_n" ? 10 : 100);

  return {
    operation: "find",
    collection,
    ...(hasFilter ? { filter } : {}),
    ...(projection ? { projection } : {}),
    ...(sort ? { sort } : {}),
    ...(ir.offset !== null && ir.offset !== undefined ? { skip: ir.offset } : {}),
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
  for (const j of ir.joins ?? []) {
    if (j.inferred) {
      assumptions.push(
        `Join to '${j.table}' uses an inferred relationship (${j.on}) — verify it against your schema.`
      );
    }
  }
  for (const f of ir.filters) {
    if (f.inferred) {
      assumptions.push(
        `Interpreted '${f.value}' as a filter on '${f.column}' — please verify the column choice.`
      );
    }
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
