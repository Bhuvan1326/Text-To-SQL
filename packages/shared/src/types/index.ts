/**
 * Core domain types. Kept dependency-free (no Zod here) so both the
 * backend and, later, the frontend can import pure types without pulling
 * in a validation library. Zod schemas that mirror these types live in
 * ./schemas and are the actual runtime-validated request/response contracts.
 */

export const SUPPORTED_DIALECTS = [
  "sqlite",
  "postgresql",
  "mysql",
  "oracle",
  "mssql",
  "mongodb"
] as const;
export type DialectId = (typeof SUPPORTED_DIALECTS)[number];

/** Dialects with a working, tested execution adapter in the current build. */
export const EXECUTABLE_DIALECTS: readonly DialectId[] = ["sqlite"];

/** Dialects with generation + validation support (SQLGlot-backed) but no execution adapter yet. */
export const SQL_GENERATION_ONLY_DIALECTS: readonly DialectId[] = [
  "postgresql",
  "mysql",
  "oracle",
  "mssql"
];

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
  sourceType: "ddl_text" | "manual" | "sqlite_upload" | "csv_import" | "json_import";
  tables: SchemaTable[];
  createdAt: string;
}

/** Structured generation response — mirrors the original product spec §7 contract. */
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
}

export interface SafetyReport {
  validated: boolean;
  readOnly: boolean;
  issues: string[];
  unauthorizedIdentifiers: string[];
}

/** Semantic intermediate representation — original product spec §8. */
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
  filters: Array<{ column: string; op: string; value: string }>;
  groupBy: string[];
  dateRange: { column: string; from: string | null; to: string | null } | null;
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
