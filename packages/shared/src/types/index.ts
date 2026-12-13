export const SUPPORTED_DIALECTS = [
  "sqlite",
  "postgresql",
  "mysql",
  "oracle",
  "mssql",
  "mongodb"
] as const;
export type DialectId = (typeof SUPPORTED_DIALECTS)[number];

export const EXECUTABLE_DIALECTS: readonly DialectId[] = [
  "sqlite",
  "postgresql",
  "mysql",
  "oracle",
  "mssql",
  "mongodb"
];

export const REMOTE_DIALECTS: readonly DialectId[] = [
  "postgresql",
  "mysql",
  "oracle",
  "mssql",
  "mongodb"
];

export const SQL_GENERATION_ONLY_DIALECTS: readonly DialectId[] = [];

export type QueryLanguage = "sql" | "mongodb_pipeline";

export const SUPPORTED_LANGUAGES = ["en", "hi", "mr"] as const;
export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number];

export const APP_MODES = ["query_generator", "schema_only", "private_execution"] as const;
export type AppMode = (typeof APP_MODES)[number];

export interface SchemaColumn {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  sensitive: boolean;
}

export interface ForeignKey {
  column: string;
  referencesTable: string;
  referencesColumn: string;
}

export interface SchemaTable {
  name: string;
  columns: SchemaColumn[];
  foreignKeys: ForeignKey[];
  indexes: string[];
  approxRowCount: number | null;
  isView: boolean;
}

export interface SchemaSnapshot {
  schemaId: string;
  sessionId: string;
  dialect: DialectId;
  sourceType:
    "ddl_text" | "manual" | "sqlite_upload" | "csv_import" | "json_import" | "remote_connection";
  tables: SchemaTable[];
  createdAt: string;
}

export interface SensitiveColumnDependency {
  table: string;
  column: string;
  type: string;
  reason: string;
}

export interface SensitiveColumnApprovalRequest {
  approvalId: string;
  expiresAt: string;
  columns: SensitiveColumnDependency[];
}

export interface GeneratedQueryResult {
  queryId: string;
  status: "success" | "needs_clarification" | "error";
  dialect: DialectId;
  queryType: "SELECT" | "FIND" | "AGGREGATE" | null;
  queryLanguage: QueryLanguage | null;
  query: string | null;
  formattedQuery: string | null;
  explanation: string | null;
  tablesUsed: string[];
  columnsUsed: string[];
  assumptions: string[];
  needsClarification: boolean;
  clarificationQuestion: string | null;
  confidence: number | null;
  warnings: string[];
  safety: SafetyReport | null;
  approvalRequest?: SensitiveColumnApprovalRequest | null;
  schemaContext?: "none" | "provided";
  inferredIdentifiers?: string[];
  complexity?: "easy" | "medium" | "hard" | "expert";
  semanticValidation?: { passed: boolean; issues: string[] } | null;
  executionEligible?: boolean;
}

export interface SafetyReport {
  validated: boolean;
  readOnly: boolean;
  issues: string[];
  unauthorizedIdentifiers: string[];
  identifierScope?: "schema" | "syntax_only";
}

export interface SemanticIR {
  intent:
    | "filter"
    | "sort"
    | "top_n"
    | "bottom_n"
    | "aggregate"
    | "group"
    | "count"
    | "avg_min_max"
    | "date_range"
    | "join"
    | "distinct"
    | "pagination"
    | "group_comparison"
    | "unknown";
  entity: string | null;
  metric: string | null;
  sortDirection: "ascending" | "descending" | null;
  limit: number | null;
  filters: Array<{ column: string; op: string; value: string; inferred?: boolean }>;
  groupBy: string[];
  dateRange: {
    column: string;
    from: string | null;
    to: string | null;
    kind?:
      | "year"
      | "month"
      | "before_year"
      | "after_year"
      | "current_month"
      | "past_days"
      | "today"
      | "yesterday"
      | null;
    days?: number | null;
  } | null;
  joins?: Array<{
    table: string;
    kind: "inner" | "left" | "right" | "full";
    on: string;
    inferred?: boolean;
  }>;
  having?: Array<{ column: string; op: string; value: string }>;
  orderBy?: Array<{ expr: string; direction: "asc" | "desc" }>;
  dateTrunc?: { column: string; grain: "day" | "week" | "month" | "quarter" | "year" } | null;
  offset?: number | null;
  distinct?: boolean;
  windows?: Array<{
    fn:
      | "ROW_NUMBER"
      | "RANK"
      | "DENSE_RANK"
      | "SUM"
      | "AVG"
      | "LAG"
      | "LEAD"
      | "NTILE"
      | "FIRST_VALUE"
      | "LAST_VALUE"
      | "PERCENT_RANK"
      | "CUME_DIST";
    partitionBy?: string[];
    orderBy?: string;
    column?: string;
    alias?: string;
    offset?: number;
    frame?: { preceding: number } | "unbounded_both";
  }>;
  extraAggs?: Array<{
    fn: "COUNT" | "SUM" | "AVG" | "MIN" | "MAX";
    alias: string;
    column?: string;
  }>;
  ctes?: Array<{
    name: string;
    kind: "group_lookup" | "ranked_rows";
    table: string;
    groupBy?: string[];
    aggs?: Array<{
      fn: "AVG" | "SUM" | "COUNT" | "MIN" | "MAX";
      column?: string;
      alias: string;
    }>;
    windows?: NonNullable<SemanticIR["windows"]>;
    innerFilters?: Array<{ column: string; op: string; value: string }>;
    innerDateRange?: SemanticIR["dateRange"];
    joinOn?: string;
    outerWhere?: Array<{ column: string; op: string; value: string }>;
  }>;
  analyticalCols?: Array<{
    kind: "pct_of_total" | "diff_prev" | "diff_next" | "running_share";
    column: string;
    alias: string;
    partitionBy?: string[];
    orderBy?: string;
  }>;
  setOps?: Array<"UNION" | "INTERSECT" | "EXCEPT">;
  subqueries?: Array<{ kind: "exists" | "scalar" | "in"; table: string; description: string }>;
  caseExprs?: Array<{ condition: string; thenValue: string }>;
  aggFn?: "SUM" | "AVG" | "MIN" | "MAX" | "COUNT" | null;
  complexity?: "easy" | "medium" | "hard" | "expert";
}

export interface ExecutionResult {
  executionId: string;
  columns: Array<{ name: string; type: string }>;
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
  executionTimeMs: number;
  chartSuggestion: {
    type: "bar" | "line" | "pie" | "none";
    x: string | null;
    y: string | null;
  } | null;
}

export interface PrivacySettings {
  cloudAiEnabled: boolean;
  localModelEnabled: boolean;
  saveQueryHistory: boolean;
  saveUploadedDatabase: boolean;
  allowTelemetry: boolean;
}
