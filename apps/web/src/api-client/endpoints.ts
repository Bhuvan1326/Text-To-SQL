import type {
  ConnectionStatusView,
  DialectId,
  LanguageCode,
  RemoteConnectionConfig,
  SchemaObjectInfo,
  SchemaTable
} from "@text-to-sql/shared";

import { api } from "./client.js";
import type {
  ExecutionResult,
  GeneratedQueryResult,
  QueryHistoryEntry,
  SchemaView,
  SessionView,
  ValidateQueryView
} from "./types.js";

export function createSession(locale: LanguageCode) {
  return api.post<SessionView>("/sessions", { locale });
}

export function getSession(sessionId: string) {
  return api.get<SessionView>(`/sessions/${sessionId}`);
}

export function deleteSession(sessionId: string) {
  return api.delete<void>(`/sessions/${sessionId}`);
}

export interface ManualTableInput {
  name: string;
  columns: Array<{ name: string; type: string; nullable: boolean; primaryKey: boolean }>;
  foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
}

export function parseSchemaDdl(sessionId: string, dialect: DialectId, ddl: string) {
  return api.post<SchemaView>("/schema/parse", {
    sessionId,
    dialect,
    input: { type: "ddl_text", content: ddl }
  });
}

export function parseSchemaManual(
  sessionId: string,
  dialect: DialectId,
  tables: ManualTableInput[]
) {
  return api.post<SchemaView>("/schema/parse", {
    sessionId,
    dialect,
    input: { type: "manual", tables }
  });
}

export function uploadDataFile(sessionId: string, file: File) {
  const formData = new FormData();
  formData.append("sessionId", sessionId);
  formData.append("file", file);
  return api.upload<SchemaView>("/schema/upload", formData);
}

export function approveSchema(schemaId: string, sessionId: string) {
  return api.post<SchemaView>(`/schema/${schemaId}/approve`, { sessionId });
}

export function getSchema(sessionId: string) {
  return api.get<SchemaView>(`/schema/${sessionId}`);
}

export function testConnection(config: RemoteConnectionConfig) {
  return api.post<{ ok: boolean }>("/connections/test", { config });
}

export function connectDatabase(sessionId: string, config: RemoteConnectionConfig) {
  return api.post<ConnectionStatusView>("/connections", { sessionId, config });
}

export function getConnection(sessionId: string) {
  return api.get<ConnectionStatusView>(`/connections/${sessionId}`);
}

export function disconnectDatabase(sessionId: string) {
  return api.delete<void>(`/connections/${sessionId}`);
}

export function listConnectionObjects(
  sessionId: string,
  kind: "databases" | "schemas" | "tables" | "collections",
  parent?: string
) {
  const params = new URLSearchParams({ kind });
  if (parent) params.set("parent", parent);
  return api.get<{ objects: SchemaObjectInfo[] }>(
    `/connections/${sessionId}/objects?${params.toString()}`
  );
}

export function activateConnectionSchema(
  sessionId: string,
  opts?: { schema?: string; collection?: string; database?: string }
) {
  return api.post<SchemaView>(`/connections/${sessionId}/schema`, { sessionId, ...opts });
}

export interface GenerateQueryInput {
  sessionId: string;
  schemaId?: string;
  dialect: DialectId;
  inputLanguage: LanguageCode;
  outputLanguage: LanguageCode;
  question: string;
  priorQueryId?: string | null;
  approvedSensitiveColumns?: string[];
  approvalId?: string;
}

export function generateQuery(input: GenerateQueryInput) {
  return api.post<GeneratedQueryResult>("/query/generate", input);
}

export function validateQuery(input: {
  sessionId: string;
  schemaId?: string;
  dialect: DialectId;
  query: string;
}) {
  return api.post<ValidateQueryView>("/query/validate", input);
}

export function executeQuery(input: { sessionId: string; queryId: string; query: string }) {
  return api.post<ExecutionResult>("/query/execute", { ...input, confirm: true });
}

export function followUpQuery(input: {
  sessionId: string;
  priorQueryId: string;
  question: string;
  outputLanguage: LanguageCode;
  approvedSensitiveColumns?: string[];
  approvalId?: string;
}) {
  return api.post<GeneratedQueryResult>("/query/follow-up", input);
}

export function listHistory(sessionId: string, page = 0, pageSize = 20) {
  return api.get<{ entries: QueryHistoryEntry[]; total: number; page: number; pageSize: number }>(
    `/history?sessionId=${sessionId}&page=${page}&pageSize=${pageSize}`
  );
}

export function saveToHistory(sessionId: string, queryId: string) {
  return api.post<QueryHistoryEntry>("/history", { sessionId, queryId });
}

export function deleteHistoryEntry(historyId: string, sessionId: string) {
  return api.delete<void>(`/history/${historyId}?sessionId=${sessionId}`);
}

export function getSettings(sessionId: string) {
  return api.get<{ privacy: SessionView["privacy"]; app: { defaultDialect: DialectId } }>(
    `/settings?sessionId=${sessionId}`
  );
}

export function patchSettings(sessionId: string, privacy: Partial<SessionView["privacy"]>) {
  return api.patch<{ privacy: SessionView["privacy"]; app: { defaultDialect: DialectId } }>(
    "/settings",
    {
      sessionId,
      privacy
    }
  );
}

export type { SchemaTable };
