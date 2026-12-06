import type {
  AppMode,
  DialectId,
  GeneratedQueryResult,
  PrivacySettings,
  SchemaTable,
  SemanticIR,
  SensitiveColumnDependency
} from "@querypilot/shared";

export interface SessionRecord {
  sessionId: string;
  locale: string;
  dialect: DialectId | null;
  schemaId: string | null;
  executionAllowed: boolean;
  privacy: PrivacySettings;
  createdAt: string;
  expiresAt: string;
  workspaceDir: string | null;
}

export interface SchemaSnapshotRecord {
  schemaId: string;
  sessionId: string;
  dialect: DialectId;
  sourceType:
    "ddl_text" | "manual" | "sqlite_upload" | "csv_import" | "json_import" | "remote_connection";
  tables: SchemaTable[];
  sqliteFilePath: string | null;
  createdAt: string;
}

export interface GeneratedQueryRecord {
  queryId: string;
  sessionId: string;
  schemaId: string | null;
  question: string;
  result: GeneratedQueryResult;
  ir: SemanticIR | null;
  createdAt: string;
}

export interface SensitiveApprovalGrant {
  approvalId: string;
  sessionId: string;
  schemaId: string;
  question: string;
  columns: SensitiveColumnDependency[];
  createdAt: string;
  expiresAt: string;
}

export interface QueryHistoryRecord {
  historyId: string;
  sessionId: string;
  queryId: string;
  question: string;
  dialect: DialectId;
  query: string;
  explanation: string | null;
  createdAt: string;
}

export function computeMode(
  session: Pick<SessionRecord, "executionAllowed" | "schemaId">
): AppMode {
  if (session.executionAllowed) return "private_execution";
  if (session.schemaId) return "schema_only";
  return "query_generator";
}

export interface MetadataStore {
  createSession(record: SessionRecord): SessionRecord;
  getSession(sessionId: string): SessionRecord | null;
  listSessions(): SessionRecord[];
  updateSession(sessionId: string, patch: Partial<SessionRecord>): SessionRecord | null;
  deleteSession(sessionId: string): boolean;

  saveSchemaSnapshot(record: SchemaSnapshotRecord): SchemaSnapshotRecord;
  getSchemaSnapshot(schemaId: string): SchemaSnapshotRecord | null;
  getLatestSchemaForSession(sessionId: string): SchemaSnapshotRecord | null;
  deleteSchemaForSession(sessionId: string): void;

  savePendingSchema(record: SchemaSnapshotRecord): SchemaSnapshotRecord;
  getPendingSchema(schemaId: string): SchemaSnapshotRecord | null;
  approvePendingSchema(schemaId: string): SchemaSnapshotRecord | null;
  deletePendingSchemasForSession(sessionId: string): void;

  saveGeneratedQuery(record: GeneratedQueryRecord): GeneratedQueryRecord;
  getGeneratedQuery(queryId: string): GeneratedQueryRecord | null;
  deleteGeneratedQueriesForSession(sessionId: string): void;

  saveSensitiveApproval(record: SensitiveApprovalGrant): SensitiveApprovalGrant;
  getSensitiveApproval(approvalId: string): SensitiveApprovalGrant | null;
  deleteSensitiveApprovalsForSession(sessionId: string): void;

  saveHistoryEntry(record: QueryHistoryRecord): QueryHistoryRecord;
  listHistoryForSession(
    sessionId: string,
    page: number,
    pageSize: number
  ): { entries: QueryHistoryRecord[]; total: number };
  getHistoryEntry(historyId: string): QueryHistoryRecord | null;
  deleteHistoryEntry(historyId: string): boolean;
  deleteHistoryForSession(sessionId: string): void;
}

export class InMemoryMetadataStore implements MetadataStore {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly schemas = new Map<string, SchemaSnapshotRecord>();
  private readonly pendingSchemas = new Map<string, SchemaSnapshotRecord>();
  private readonly queries = new Map<string, GeneratedQueryRecord>();
  private readonly sensitiveApprovals = new Map<string, SensitiveApprovalGrant>();
  private readonly history = new Map<string, QueryHistoryRecord>();

  createSession(record: SessionRecord): SessionRecord {
    this.sessions.set(record.sessionId, record);
    return record;
  }

  listSessions(): SessionRecord[] {
    return [...this.sessions.values()];
  }

  getSession(sessionId: string): SessionRecord | null {
    return this.sessions.get(sessionId) ?? null;
  }

  updateSession(sessionId: string, patch: Partial<SessionRecord>): SessionRecord | null {
    const existing = this.sessions.get(sessionId);
    if (!existing) return null;
    const updated = { ...existing, ...patch };
    this.sessions.set(sessionId, updated);
    return updated;
  }

  deleteSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  saveSchemaSnapshot(record: SchemaSnapshotRecord): SchemaSnapshotRecord {
    this.schemas.set(record.schemaId, record);
    return record;
  }

  getSchemaSnapshot(schemaId: string): SchemaSnapshotRecord | null {
    return this.schemas.get(schemaId) ?? null;
  }

  getLatestSchemaForSession(sessionId: string): SchemaSnapshotRecord | null {
    let latest: SchemaSnapshotRecord | null = null;
    for (const snapshot of this.schemas.values()) {
      if (snapshot.sessionId !== sessionId) continue;
      if (!latest || snapshot.createdAt > latest.createdAt) latest = snapshot;
    }
    return latest;
  }

  deleteSchemaForSession(sessionId: string): void {
    for (const [id, snapshot] of this.schemas.entries()) {
      if (snapshot.sessionId === sessionId) this.schemas.delete(id);
    }
  }

  savePendingSchema(record: SchemaSnapshotRecord): SchemaSnapshotRecord {
    this.pendingSchemas.set(record.schemaId, record);
    return record;
  }

  getPendingSchema(schemaId: string): SchemaSnapshotRecord | null {
    return this.pendingSchemas.get(schemaId) ?? null;
  }

  approvePendingSchema(schemaId: string): SchemaSnapshotRecord | null {
    const record = this.pendingSchemas.get(schemaId);
    if (!record) return null;
    this.pendingSchemas.delete(schemaId);
    this.schemas.set(record.schemaId, record);
    return record;
  }

  deletePendingSchemasForSession(sessionId: string): void {
    for (const [id, snapshot] of this.pendingSchemas.entries()) {
      if (snapshot.sessionId === sessionId) this.pendingSchemas.delete(id);
    }
  }

  saveGeneratedQuery(record: GeneratedQueryRecord): GeneratedQueryRecord {
    this.queries.set(record.queryId, record);
    return record;
  }

  getGeneratedQuery(queryId: string): GeneratedQueryRecord | null {
    return this.queries.get(queryId) ?? null;
  }

  deleteGeneratedQueriesForSession(sessionId: string): void {
    for (const [id, query] of this.queries.entries()) {
      if (query.sessionId === sessionId) this.queries.delete(id);
    }
  }

  saveSensitiveApproval(record: SensitiveApprovalGrant): SensitiveApprovalGrant {
    this.sensitiveApprovals.set(record.approvalId, record);
    return record;
  }

  getSensitiveApproval(approvalId: string): SensitiveApprovalGrant | null {
    return this.sensitiveApprovals.get(approvalId) ?? null;
  }

  deleteSensitiveApprovalsForSession(sessionId: string): void {
    for (const [id, grant] of this.sensitiveApprovals.entries()) {
      if (grant.sessionId === sessionId) this.sensitiveApprovals.delete(id);
    }
  }

  saveHistoryEntry(record: QueryHistoryRecord): QueryHistoryRecord {
    this.history.set(record.historyId, record);
    return record;
  }

  listHistoryForSession(
    sessionId: string,
    page: number,
    pageSize: number
  ): { entries: QueryHistoryRecord[]; total: number } {
    const all = [...this.history.values()]
      .filter((h) => h.sessionId === sessionId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const start = page * pageSize;
    return { entries: all.slice(start, start + pageSize), total: all.length };
  }

  getHistoryEntry(historyId: string): QueryHistoryRecord | null {
    return this.history.get(historyId) ?? null;
  }

  deleteHistoryEntry(historyId: string): boolean {
    return this.history.delete(historyId);
  }

  deleteHistoryForSession(sessionId: string): void {
    for (const [id, entry] of this.history.entries()) {
      if (entry.sessionId === sessionId) this.history.delete(id);
    }
  }
}
