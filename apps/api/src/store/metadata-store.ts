import type {
  AppMode,
  DialectId,
  GeneratedQueryResult,
  PrivacySettings,
  SchemaTable,
  SemanticIR
} from "@querypilot/shared";

/**
 * Metadata store abstraction. The current implementation (below) is
 * in-memory, which is a deliberate Phase-3 simplification: this sandbox
 * has no reachable Postgres server to develop/test against (see
 * docs/PHASE_3_QUERY_ENGINE_PROGRESS.md decision log). The interface is
 * shaped so a Postgres-backed implementation can be substituted later
 * without touching route code — every route depends on `MetadataStore`,
 * never on the concrete class.
 *
 * Consequence of this simplification, stated plainly: session/schema/
 * query state does NOT survive an API process restart, and does NOT work
 * across multiple API instances. This is acceptable for local/single-
 * instance use but is a real limitation for a production multi-instance
 * deployment — tracked in docs/TODO.md.
 */
export interface SessionRecord {
  sessionId: string;
  locale: string;
  dialect: DialectId | null;
  schemaId: string | null;
  /** True once a real database (currently: an uploaded SQLite file) is attached and executable. */
  executionAllowed: boolean;
  privacy: PrivacySettings;
  createdAt: string;
  expiresAt: string;
  /** Filesystem path to the session's isolated temp workspace directory, if any files have been written. */
  workspaceDir: string | null;
}

export interface SchemaSnapshotRecord {
  schemaId: string;
  sessionId: string;
  dialect: DialectId;
  sourceType: "ddl_text" | "manual" | "sqlite_upload" | "csv_import" | "json_import";
  tables: SchemaTable[];
  /** Present only for sourceType 'sqlite_upload'/'csv_import': path to the read-only-openable SQLite file. */
  sqliteFilePath: string | null;
  createdAt: string;
}

export interface GeneratedQueryRecord {
  queryId: string;
  sessionId: string;
  schemaId: string;
  /** The natural-language question that produced this result — needed so a saved history entry can show what was actually asked, not just the resulting query. */
  question: string;
  result: GeneratedQueryResult;
  ir: SemanticIR | null;
  createdAt: string;
}

/**
 * A saved history entry (product spec §21/§13: "Save query history" is
 * opt-in and off by default). Deliberately stores only the query text,
 * question, and explanation — never raw result rows and never anything
 * about an uploaded database file (docs/API_CONTRACT.md §4: "and its
 * result metadata, never raw rows beyond what's already been shown").
 */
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

  /**
   * Pending (not-yet-approved) schema snapshots, used by the CSV/JSON
   * import flow (product spec §13/§14: infer schema -> show preview ->
   * user approves -> committed). Kept in a separate store from the
   * "real" schemas map so an unapproved import is never accidentally
   * picked up by getLatestSchemaForSession or attached to a session.
   */
  savePendingSchema(record: SchemaSnapshotRecord): SchemaSnapshotRecord;
  getPendingSchema(schemaId: string): SchemaSnapshotRecord | null;
  /** Moves a pending schema into the committed store and returns it, or null if it didn't exist. */
  approvePendingSchema(schemaId: string): SchemaSnapshotRecord | null;
  deletePendingSchemasForSession(sessionId: string): void;

  saveGeneratedQuery(record: GeneratedQueryRecord): GeneratedQueryRecord;
  getGeneratedQuery(queryId: string): GeneratedQueryRecord | null;
  deleteGeneratedQueriesForSession(sessionId: string): void;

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
