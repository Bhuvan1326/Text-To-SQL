import type {
  AppMode,
  DialectId,
  GeneratedQueryResult,
  PrivacySettings,
  SchemaTable,
  SemanticIR,
  SensitiveColumnDependency
} from "@text-to-sql/shared";

export interface SessionRecord {
  sessionId: string;
  userId?: string | null;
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

export interface UserRecord {
  userId: string;
  email: string;
  passwordHash: string;
  createdAt: string;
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
  createSession(record: SessionRecord): Promise<SessionRecord>;
  getSession(sessionId: string): Promise<SessionRecord | null>;
  listSessions(): Promise<SessionRecord[]>;
  updateSession(sessionId: string, patch: Partial<SessionRecord>): Promise<SessionRecord | null>;
  deleteSession(sessionId: string): Promise<boolean>;

  saveSchemaSnapshot(record: SchemaSnapshotRecord): Promise<SchemaSnapshotRecord>;
  getSchemaSnapshot(schemaId: string): Promise<SchemaSnapshotRecord | null>;
  getLatestSchemaForSession(sessionId: string): Promise<SchemaSnapshotRecord | null>;
  deleteSchemaForSession(sessionId: string): Promise<void>;

  savePendingSchema(record: SchemaSnapshotRecord): Promise<SchemaSnapshotRecord>;
  getPendingSchema(schemaId: string): Promise<SchemaSnapshotRecord | null>;
  approvePendingSchema(schemaId: string): Promise<SchemaSnapshotRecord | null>;
  deletePendingSchemasForSession(sessionId: string): Promise<void>;

  saveGeneratedQuery(record: GeneratedQueryRecord): Promise<GeneratedQueryRecord>;
  getGeneratedQuery(queryId: string): Promise<GeneratedQueryRecord | null>;
  deleteGeneratedQueriesForSession(sessionId: string): Promise<void>;

  saveSensitiveApproval(record: SensitiveApprovalGrant): Promise<SensitiveApprovalGrant>;
  getSensitiveApproval(approvalId: string): Promise<SensitiveApprovalGrant | null>;
  deleteSensitiveApprovalsForSession(sessionId: string): Promise<void>;

  saveHistoryEntry(record: QueryHistoryRecord): Promise<QueryHistoryRecord>;
  listHistoryForSession(
    sessionId: string,
    page: number,
    pageSize: number
  ): Promise<{ entries: QueryHistoryRecord[]; total: number }>;
  getHistoryEntry(historyId: string): Promise<QueryHistoryRecord | null>;
  deleteHistoryEntry(historyId: string): Promise<boolean>;
  deleteHistoryForSession(sessionId: string): Promise<void>;

  createUser(record: UserRecord): Promise<UserRecord>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(userId: string): Promise<UserRecord | null>;
}

export class InMemoryMetadataStore implements MetadataStore {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly schemas = new Map<string, SchemaSnapshotRecord>();
  private readonly pendingSchemas = new Map<string, SchemaSnapshotRecord>();
  private readonly queries = new Map<string, GeneratedQueryRecord>();
  private readonly sensitiveApprovals = new Map<string, SensitiveApprovalGrant>();
  private readonly history = new Map<string, QueryHistoryRecord>();
  private readonly users = new Map<string, UserRecord>();
  private readonly usersByEmail = new Map<string, string>();

  async createSession(record: SessionRecord): Promise<SessionRecord> {
    this.sessions.set(record.sessionId, record);
    return record;
  }

  async listSessions(): Promise<SessionRecord[]> {
    return [...this.sessions.values()];
  }

  async getSession(sessionId: string): Promise<SessionRecord | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  async updateSession(
    sessionId: string,
    patch: Partial<SessionRecord>
  ): Promise<SessionRecord | null> {
    const existing = this.sessions.get(sessionId);
    if (!existing) return null;
    const updated = { ...existing, ...patch };
    this.sessions.set(sessionId, updated);
    return updated;
  }

  async deleteSession(sessionId: string): Promise<boolean> {
    return this.sessions.delete(sessionId);
  }

  async saveSchemaSnapshot(record: SchemaSnapshotRecord): Promise<SchemaSnapshotRecord> {
    this.schemas.set(record.schemaId, record);
    return record;
  }

  async getSchemaSnapshot(schemaId: string): Promise<SchemaSnapshotRecord | null> {
    return this.schemas.get(schemaId) ?? null;
  }

  async getLatestSchemaForSession(sessionId: string): Promise<SchemaSnapshotRecord | null> {
    let latest: SchemaSnapshotRecord | null = null;
    for (const snapshot of this.schemas.values()) {
      if (snapshot.sessionId !== sessionId) continue;
      if (!latest || snapshot.createdAt > latest.createdAt) latest = snapshot;
    }
    return latest;
  }

  async deleteSchemaForSession(sessionId: string): Promise<void> {
    for (const [id, snapshot] of this.schemas.entries()) {
      if (snapshot.sessionId === sessionId) this.schemas.delete(id);
    }
  }

  async savePendingSchema(record: SchemaSnapshotRecord): Promise<SchemaSnapshotRecord> {
    this.pendingSchemas.set(record.schemaId, record);
    return record;
  }

  async getPendingSchema(schemaId: string): Promise<SchemaSnapshotRecord | null> {
    return this.pendingSchemas.get(schemaId) ?? null;
  }

  async approvePendingSchema(schemaId: string): Promise<SchemaSnapshotRecord | null> {
    const record = this.pendingSchemas.get(schemaId);
    if (!record) return null;
    this.pendingSchemas.delete(schemaId);
    this.schemas.set(record.schemaId, record);
    return record;
  }

  async deletePendingSchemasForSession(sessionId: string): Promise<void> {
    for (const [id, snapshot] of this.pendingSchemas.entries()) {
      if (snapshot.sessionId === sessionId) this.pendingSchemas.delete(id);
    }
  }

  async saveGeneratedQuery(record: GeneratedQueryRecord): Promise<GeneratedQueryRecord> {
    this.queries.set(record.queryId, record);
    return record;
  }

  async getGeneratedQuery(queryId: string): Promise<GeneratedQueryRecord | null> {
    return this.queries.get(queryId) ?? null;
  }

  async deleteGeneratedQueriesForSession(sessionId: string): Promise<void> {
    for (const [id, query] of this.queries.entries()) {
      if (query.sessionId === sessionId) this.queries.delete(id);
    }
  }

  async saveSensitiveApproval(record: SensitiveApprovalGrant): Promise<SensitiveApprovalGrant> {
    this.sensitiveApprovals.set(record.approvalId, record);
    return record;
  }

  async getSensitiveApproval(approvalId: string): Promise<SensitiveApprovalGrant | null> {
    return this.sensitiveApprovals.get(approvalId) ?? null;
  }

  async deleteSensitiveApprovalsForSession(sessionId: string): Promise<void> {
    for (const [id, grant] of this.sensitiveApprovals.entries()) {
      if (grant.sessionId === sessionId) this.sensitiveApprovals.delete(id);
    }
  }

  async saveHistoryEntry(record: QueryHistoryRecord): Promise<QueryHistoryRecord> {
    this.history.set(record.historyId, record);
    return record;
  }

  async listHistoryForSession(
    sessionId: string,
    page: number,
    pageSize: number
  ): Promise<{ entries: QueryHistoryRecord[]; total: number }> {
    const all = [...this.history.values()]
      .filter((h) => h.sessionId === sessionId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const start = page * pageSize;
    return { entries: all.slice(start, start + pageSize), total: all.length };
  }

  async getHistoryEntry(historyId: string): Promise<QueryHistoryRecord | null> {
    return this.history.get(historyId) ?? null;
  }

  async deleteHistoryEntry(historyId: string): Promise<boolean> {
    return this.history.delete(historyId);
  }

  async deleteHistoryForSession(sessionId: string): Promise<void> {
    for (const [id, entry] of this.history.entries()) {
      if (entry.sessionId === sessionId) this.history.delete(id);
    }
  }

  async createUser(record: UserRecord): Promise<UserRecord> {
    this.users.set(record.userId, record);
    this.usersByEmail.set(record.email, record.userId);
    return record;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const userId = this.usersByEmail.get(email);
    return userId ? (this.users.get(userId) ?? null) : null;
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    return this.users.get(userId) ?? null;
  }
}
