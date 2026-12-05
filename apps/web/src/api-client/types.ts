/**
 * Types mirroring exactly what apps/api actually returns (verified against
 * apps/api/src/routes/{sessions,schema,query}.ts). Kept local to the
 * frontend rather than re-exported from @querypilot/shared because these
 * are *view* shapes (camelCase response bodies, envelope-unwrapped) rather
 * than the request-side Zod schemas that package already owns.
 */
import type {
  DialectId,
  ExecutionResult,
  GeneratedQueryResult,
  LanguageCode,
  SchemaTable
} from "@querypilot/shared";

export type AppMode = "query_generator" | "schema_only" | "private_execution";

export interface SessionView {
  sessionId: string;
  mode: AppMode;
  dialect: DialectId | null;
  databaseConnected: boolean;
  schemaAvailable: boolean;
  executionAllowed: boolean;
  cloudAiEnabled: boolean;
  localModelEnabled: boolean;
  retentionDeadline: string;
  createdAt: string;
  privacy: {
    cloudAiEnabled: boolean;
    localModelEnabled: boolean;
    saveQueryHistory: boolean;
    saveUploadedDatabase: boolean;
    allowTelemetry: boolean;
  };
}

export interface SchemaView {
  schemaId: string;
  sourceType: "ddl_text" | "manual" | "sqlite_upload" | "csv_import" | "json_import";
  dialect: DialectId;
  tables: SchemaTable[];
  warnings: string[];
  displayName?: string;
  requiresApproval?: boolean;
}

export interface ValidateQueryView {
  validated: boolean;
  readOnly: boolean;
  issues: string[];
  unauthorizedIdentifiers: string[];
  tablesUsed: string[];
  columnsUsed: string[];
  normalizedQuery: string | null;
}

export interface ApiErrorBody {
  status: "error";
  requestId: string;
  error: { code: string; message: string; details: unknown };
}

export class ApiError extends Error {
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string;

  constructor(body: ApiErrorBody) {
    super(body.error.message);
    this.name = "ApiError";
    this.code = body.error.code;
    this.details = body.error.details;
    this.requestId = body.requestId;
  }
}

export interface QueryHistoryEntry {
  historyId: string;
  sessionId: string;
  queryId: string;
  question: string;
  dialect: DialectId;
  query: string;
  explanation: string | null;
  createdAt: string;
}

export type { GeneratedQueryResult, ExecutionResult, DialectId, LanguageCode };
