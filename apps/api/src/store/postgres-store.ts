/* eslint-disable no-restricted-syntax --
   Every query below is a compile-time constant template: the only
   interpolations are *_COLS column lists defined in this file, and all
   values are bound via $n parameters. No user input is ever interpolated. */
import type { Pool } from "pg";

import type {
  GeneratedQueryRecord,
  MetadataStore,
  QueryHistoryRecord,
  SchemaSnapshotRecord,
  SensitiveApprovalGrant,
  SessionRecord,
  UserRecord
} from "./metadata-store.js";

type Row = Record<string, unknown>;

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapSession(r: Row): SessionRecord {
  return {
    sessionId: String(r.session_id),
    userId: (r.user_id as string | null) ?? null,
    locale: String(r.locale),
    dialect: (r.dialect as SessionRecord["dialect"]) ?? null,
    schemaId: (r.schema_id as string | null) ?? null,
    executionAllowed: Boolean(r.execution_allowed),
    privacy: r.privacy as SessionRecord["privacy"],
    createdAt: iso(r.created_at),
    expiresAt: iso(r.expires_at),
    workspaceDir: (r.workspace_dir as string | null) ?? null
  };
}

function mapSnapshot(r: Row): SchemaSnapshotRecord {
  return {
    schemaId: String(r.schema_id),
    sessionId: String(r.session_id),
    dialect: r.dialect as SchemaSnapshotRecord["dialect"],
    sourceType: r.source_type as SchemaSnapshotRecord["sourceType"],
    tables: r.tables as SchemaSnapshotRecord["tables"],
    sqliteFilePath: (r.sqlite_file_path as string | null) ?? null,
    createdAt: iso(r.created_at)
  };
}

function mapQuery(r: Row): GeneratedQueryRecord {
  return {
    queryId: String(r.query_id),
    sessionId: String(r.session_id),
    schemaId: (r.schema_id as string | null) ?? null,
    question: String(r.question),
    result: r.result as GeneratedQueryRecord["result"],
    ir: (r.ir as GeneratedQueryRecord["ir"]) ?? null,
    createdAt: iso(r.created_at)
  };
}

function mapApproval(r: Row): SensitiveApprovalGrant {
  return {
    approvalId: String(r.approval_id),
    sessionId: String(r.session_id),
    schemaId: String(r.schema_id),
    question: String(r.question),
    columns: r.columns as SensitiveApprovalGrant["columns"],
    createdAt: iso(r.created_at),
    expiresAt: iso(r.expires_at)
  };
}

function mapHistory(r: Row): QueryHistoryRecord {
  return {
    historyId: String(r.history_id),
    sessionId: String(r.session_id),
    queryId: String(r.query_id),
    question: String(r.question),
    dialect: r.dialect as QueryHistoryRecord["dialect"],
    query: String(r.query),
    explanation: (r.explanation as string | null) ?? null,
    createdAt: iso(r.created_at)
  };
}

function mapUser(r: Row): UserRecord {
  return {
    userId: String(r.user_id),
    email: String(r.email),
    passwordHash: String(r.password_hash),
    createdAt: iso(r.created_at)
  };
}

const USER_COLS = "user_id, email, password_hash, created_at";
const SESSION_COLS =
  "session_id, user_id, locale, dialect, schema_id, execution_allowed, privacy, created_at, expires_at, workspace_dir";
const SNAPSHOT_COLS =
  "schema_id, session_id, dialect, source_type, tables, sqlite_file_path, created_at";
const QUERY_COLS = "query_id, session_id, schema_id, question, result, ir, created_at";
const APPROVAL_COLS =
  "approval_id, session_id, schema_id, question, columns, created_at, expires_at";
const HISTORY_COLS =
  "history_id, session_id, query_id, question, dialect, query, explanation, created_at";

export class PostgresMetadataStore implements MetadataStore {
  constructor(private readonly pool: Pool) {}

  async createSession(record: SessionRecord): Promise<SessionRecord> {
    await this.pool.query(
      `INSERT INTO sessions (${SESSION_COLS})
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        record.sessionId,
        record.userId ?? null,
        record.locale,
        record.dialect,
        record.schemaId,
        record.executionAllowed,
        JSON.stringify(record.privacy),
        record.createdAt,
        record.expiresAt,
        record.workspaceDir
      ]
    );
    return record;
  }

  async getSession(sessionId: string): Promise<SessionRecord | null> {
    const res = await this.pool.query(
      `SELECT ${SESSION_COLS} FROM sessions WHERE session_id = $1`,
      [sessionId]
    );
    return res.rows[0] ? mapSession(res.rows[0]) : null;
  }

  async listSessions(): Promise<SessionRecord[]> {
    const res = await this.pool.query(`SELECT ${SESSION_COLS} FROM sessions`);
    return res.rows.map(mapSession);
  }

  async updateSession(
    sessionId: string,
    patch: Partial<SessionRecord>
  ): Promise<SessionRecord | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    const push = (col: string, value: unknown) => {
      values.push(value);
      fields.push(`${col} = $${values.length}`);
    };
    if (patch.userId !== undefined) push("user_id", patch.userId);
    if (patch.locale !== undefined) push("locale", patch.locale);
    if (patch.dialect !== undefined) push("dialect", patch.dialect);
    if (patch.schemaId !== undefined) push("schema_id", patch.schemaId);
    if (patch.executionAllowed !== undefined) push("execution_allowed", patch.executionAllowed);
    if (patch.privacy !== undefined) push("privacy", JSON.stringify(patch.privacy));
    if (patch.workspaceDir !== undefined) push("workspace_dir", patch.workspaceDir);
    if (patch.expiresAt !== undefined) push("expires_at", patch.expiresAt);
    if (fields.length === 0) return this.getSession(sessionId);
    values.push(sessionId);
    const res = await this.pool.query(
      `UPDATE sessions SET ${fields.join(", ")} WHERE session_id = $${values.length} RETURNING ${SESSION_COLS}`,
      values
    );
    return res.rows[0] ? mapSession(res.rows[0]) : null;
  }

  async deleteSession(sessionId: string): Promise<boolean> {
    const res = await this.pool.query("DELETE FROM sessions WHERE session_id = $1", [sessionId]);
    return (res.rowCount ?? 0) > 0;
  }

  async saveSchemaSnapshot(record: SchemaSnapshotRecord): Promise<SchemaSnapshotRecord> {
    await this.pool.query(
      `INSERT INTO schema_snapshots (${SNAPSHOT_COLS}, approved)
       VALUES ($1,$2,$3,$4,$5,$6,$7, TRUE)
       ON CONFLICT (schema_id) DO UPDATE SET
         session_id = EXCLUDED.session_id,
         dialect = EXCLUDED.dialect,
         source_type = EXCLUDED.source_type,
         approved = TRUE,
         tables = EXCLUDED.tables,
         sqlite_file_path = EXCLUDED.sqlite_file_path,
         created_at = EXCLUDED.created_at`,
      [
        record.schemaId,
        record.sessionId,
        record.dialect,
        record.sourceType,
        JSON.stringify(record.tables),
        record.sqliteFilePath,
        record.createdAt
      ]
    );
    return record;
  }

  async getSchemaSnapshot(schemaId: string): Promise<SchemaSnapshotRecord | null> {
    const res = await this.pool.query(
      `SELECT ${SNAPSHOT_COLS} FROM schema_snapshots WHERE schema_id = $1 AND approved`,
      [schemaId]
    );
    return res.rows[0] ? mapSnapshot(res.rows[0]) : null;
  }

  async getLatestSchemaForSession(sessionId: string): Promise<SchemaSnapshotRecord | null> {
    const res = await this.pool.query(
      `SELECT ${SNAPSHOT_COLS} FROM schema_snapshots
       WHERE session_id = $1 AND approved
       ORDER BY created_at DESC LIMIT 1`,
      [sessionId]
    );
    return res.rows[0] ? mapSnapshot(res.rows[0]) : null;
  }

  async deleteSchemaForSession(sessionId: string): Promise<void> {
    await this.pool.query("DELETE FROM schema_snapshots WHERE session_id = $1 AND approved", [
      sessionId
    ]);
  }

  async savePendingSchema(record: SchemaSnapshotRecord): Promise<SchemaSnapshotRecord> {
    await this.pool.query(
      `INSERT INTO schema_snapshots (${SNAPSHOT_COLS}, approved)
       VALUES ($1,$2,$3,$4,$5,$6,$7, FALSE)
       ON CONFLICT (schema_id) DO UPDATE SET
         session_id = EXCLUDED.session_id,
         dialect = EXCLUDED.dialect,
         source_type = EXCLUDED.source_type,
         approved = FALSE,
         tables = EXCLUDED.tables,
         sqlite_file_path = EXCLUDED.sqlite_file_path,
         created_at = EXCLUDED.created_at`,
      [
        record.schemaId,
        record.sessionId,
        record.dialect,
        record.sourceType,
        JSON.stringify(record.tables),
        record.sqliteFilePath,
        record.createdAt
      ]
    );
    return record;
  }

  async getPendingSchema(schemaId: string): Promise<SchemaSnapshotRecord | null> {
    const res = await this.pool.query(
      `SELECT ${SNAPSHOT_COLS} FROM schema_snapshots WHERE schema_id = $1 AND NOT approved`,
      [schemaId]
    );
    return res.rows[0] ? mapSnapshot(res.rows[0]) : null;
  }

  async approvePendingSchema(schemaId: string): Promise<SchemaSnapshotRecord | null> {
    const res = await this.pool.query(
      `UPDATE schema_snapshots SET approved = TRUE
       WHERE schema_id = $1 AND NOT approved
       RETURNING ${SNAPSHOT_COLS}`,
      [schemaId]
    );
    return res.rows[0] ? mapSnapshot(res.rows[0]) : null;
  }

  async deletePendingSchemasForSession(sessionId: string): Promise<void> {
    await this.pool.query("DELETE FROM schema_snapshots WHERE session_id = $1 AND NOT approved", [
      sessionId
    ]);
  }

  async saveGeneratedQuery(record: GeneratedQueryRecord): Promise<GeneratedQueryRecord> {
    await this.pool.query(
      `INSERT INTO generated_queries (${QUERY_COLS})
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        record.queryId,
        record.sessionId,
        record.schemaId,
        record.question,
        JSON.stringify(record.result),
        record.ir ? JSON.stringify(record.ir) : null,
        record.createdAt
      ]
    );
    return record;
  }

  async getGeneratedQuery(queryId: string): Promise<GeneratedQueryRecord | null> {
    const res = await this.pool.query(
      `SELECT ${QUERY_COLS} FROM generated_queries WHERE query_id = $1`,
      [queryId]
    );
    return res.rows[0] ? mapQuery(res.rows[0]) : null;
  }

  async deleteGeneratedQueriesForSession(sessionId: string): Promise<void> {
    await this.pool.query("DELETE FROM generated_queries WHERE session_id = $1", [sessionId]);
  }

  async saveSensitiveApproval(record: SensitiveApprovalGrant): Promise<SensitiveApprovalGrant> {
    await this.pool.query(
      `INSERT INTO sensitive_approvals (${APPROVAL_COLS})
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        record.approvalId,
        record.sessionId,
        record.schemaId,
        record.question,
        JSON.stringify(record.columns),
        record.createdAt,
        record.expiresAt
      ]
    );
    return record;
  }

  async getSensitiveApproval(approvalId: string): Promise<SensitiveApprovalGrant | null> {
    const res = await this.pool.query(
      `SELECT ${APPROVAL_COLS} FROM sensitive_approvals WHERE approval_id = $1`,
      [approvalId]
    );
    return res.rows[0] ? mapApproval(res.rows[0]) : null;
  }

  async deleteSensitiveApprovalsForSession(sessionId: string): Promise<void> {
    await this.pool.query("DELETE FROM sensitive_approvals WHERE session_id = $1", [sessionId]);
  }

  async saveHistoryEntry(record: QueryHistoryRecord): Promise<QueryHistoryRecord> {
    await this.pool.query(
      `INSERT INTO query_history (${HISTORY_COLS})
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        record.historyId,
        record.sessionId,
        record.queryId,
        record.question,
        record.dialect,
        record.query,
        record.explanation,
        record.createdAt
      ]
    );
    return record;
  }

  async listHistoryForSession(
    sessionId: string,
    page: number,
    pageSize: number
  ): Promise<{ entries: QueryHistoryRecord[]; total: number }> {
    const [rows, count] = await Promise.all([
      this.pool.query(
        `SELECT ${HISTORY_COLS} FROM query_history
         WHERE session_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [sessionId, pageSize, page * pageSize]
      ),
      this.pool.query("SELECT COUNT(*)::int AS c FROM query_history WHERE session_id = $1", [
        sessionId
      ])
    ]);
    return {
      entries: rows.rows.map(mapHistory),
      total: Number((count.rows[0] as { c: number } | undefined)?.c ?? 0)
    };
  }

  async getHistoryEntry(historyId: string): Promise<QueryHistoryRecord | null> {
    const res = await this.pool.query(
      `SELECT ${HISTORY_COLS} FROM query_history WHERE history_id = $1`,
      [historyId]
    );
    return res.rows[0] ? mapHistory(res.rows[0]) : null;
  }

  async deleteHistoryEntry(historyId: string): Promise<boolean> {
    const res = await this.pool.query("DELETE FROM query_history WHERE history_id = $1", [
      historyId
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async deleteHistoryForSession(sessionId: string): Promise<void> {
    await this.pool.query("DELETE FROM query_history WHERE session_id = $1", [sessionId]);
  }

  async createUser(record: UserRecord): Promise<UserRecord> {
    await this.pool.query(`INSERT INTO users (${USER_COLS}) VALUES ($1,$2,$3,$4)`, [
      record.userId,
      record.email,
      record.passwordHash,
      record.createdAt
    ]);
    return record;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query(`SELECT ${USER_COLS} FROM users WHERE email = $1`, [email]);
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const res = await this.pool.query(`SELECT ${USER_COLS} FROM users WHERE user_id = $1`, [
      userId
    ]);
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  }
}
