-- QueryPilot metadata store schema (Phase 19 persistence).
-- Applied by apps/api/src/db/migrate.ts in filename order; each file runs once
-- inside a transaction and is recorded in schema_migrations.

CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL,
  locale TEXT NOT NULL,
  dialect TEXT,
  schema_id TEXT,
  execution_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  privacy JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  workspace_dir TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS schema_snapshots (
  schema_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
  dialect TEXT NOT NULL,
  source_type TEXT NOT NULL,
  approved BOOLEAN NOT NULL DEFAULT TRUE,
  tables JSONB NOT NULL,
  sqlite_file_path TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schema_snapshots_session ON schema_snapshots(session_id);

CREATE TABLE IF NOT EXISTS generated_queries (
  query_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
  schema_id TEXT,
  question TEXT NOT NULL,
  result JSONB NOT NULL,
  ir JSONB,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_generated_queries_session ON generated_queries(session_id);

CREATE TABLE IF NOT EXISTS sensitive_approvals (
  approval_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  schema_id TEXT NOT NULL,
  question TEXT NOT NULL,
  columns JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sensitive_approvals_session ON sensitive_approvals(session_id);

CREATE TABLE IF NOT EXISTS query_history (
  history_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  query_id TEXT NOT NULL,
  question TEXT NOT NULL,
  dialect TEXT NOT NULL,
  query TEXT NOT NULL,
  explanation TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_query_history_session ON query_history(session_id, created_at DESC);
