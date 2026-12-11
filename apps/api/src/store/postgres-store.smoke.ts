/* eslint-disable no-console -- manual smoke script: stdout is the interface. */
// Smoke test for PostgresMetadataStore — run manually, not part of vitest.
// Usage: DATABASE_URL=... pnpm tsx src/store/postgres-store.smoke.ts
import assert from "node:assert/strict";

import { Pool } from "pg";

import type { SessionRecord, SchemaSnapshotRecord } from "./metadata-store.js";
import { PostgresMetadataStore } from "./postgres-store.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL required");

const pool = new Pool({ connectionString: url, max: 2 });
const store = new PostgresMetadataStore(pool);
const now = new Date().toISOString();
const later = new Date(Date.now() + 3600_000).toISOString();

try {
  const session: SessionRecord = {
    sessionId: "smoke-sess-1",
    locale: "en",
    dialect: "postgresql",
    schemaId: null,
    executionAllowed: false,
    privacy: {
      cloudAiEnabled: false,
      localModelEnabled: false,
      saveQueryHistory: true,
      saveUploadedDatabase: false,
      allowTelemetry: false
    },
    createdAt: now,
    expiresAt: later,
    workspaceDir: null
  };
  await store.createSession(session);
  assert.equal((await store.getSession("smoke-sess-1"))?.locale, "en");

  const patched = await store.updateSession("smoke-sess-1", {
    dialect: "mysql",
    executionAllowed: true
  });
  assert.equal(patched?.dialect, "mysql");
  assert.equal(patched?.executionAllowed, true);
  assert.equal(patched?.locale, "en"); // untouched fields preserved

  const snap: SchemaSnapshotRecord = {
    schemaId: "smoke-schema-1",
    sessionId: "smoke-sess-1",
    dialect: "postgresql",
    sourceType: "ddl_text",
    tables: [
      {
        name: "users",
        columns: [{ name: "id", type: "integer", nullable: false }]
      } as never
    ],
    sqliteFilePath: null,
    createdAt: now
  };
  await store.saveSchemaSnapshot(snap);
  assert.equal((await store.getSchemaSnapshot("smoke-schema-1"))?.tables.length, 1);
  assert.equal((await store.getLatestSchemaForSession("smoke-sess-1"))?.schemaId, "smoke-schema-1");

  // pending schema flow
  const pending = { ...snap, schemaId: "smoke-schema-pending", sourceType: "manual" as const };
  await store.savePendingSchema(pending);
  assert.equal(
    (await store.getPendingSchema("smoke-schema-pending"))?.schemaId,
    "smoke-schema-pending"
  );
  assert.equal(await store.getSchemaSnapshot("smoke-schema-pending"), null); // not approved yet
  const approved = await store.approvePendingSchema("smoke-schema-pending");
  assert.equal(approved?.schemaId, "smoke-schema-pending");
  assert.equal(await store.getPendingSchema("smoke-schema-pending"), null); // no longer pending

  // generated query + history
  await store.saveGeneratedQuery({
    queryId: "smoke-q1",
    sessionId: "smoke-sess-1",
    schemaId: "smoke-schema-1",
    question: "show users",
    result: { sql: "SELECT * FROM users", dialect: "postgresql" } as never,
    ir: null,
    createdAt: now
  });
  assert.equal((await store.getGeneratedQuery("smoke-q1"))?.question, "show users");

  await store.saveHistoryEntry({
    historyId: "smoke-h1",
    sessionId: "smoke-sess-1",
    queryId: "smoke-q1",
    question: "show users",
    dialect: "postgresql",
    query: "SELECT * FROM users",
    explanation: null,
    createdAt: now
  });
  const hist = await store.listHistoryForSession("smoke-sess-1", 0, 10);
  assert.equal(hist.total, 1);
  assert.equal(hist.entries[0]?.historyId, "smoke-h1");

  // session delete cascades schema snapshots
  assert.equal(await store.deleteSession("smoke-sess-1"), true);
  assert.equal(await store.getSession("smoke-sess-1"), null);
  assert.equal(await store.getSchemaSnapshot("smoke-schema-1"), null);
  assert.equal(await store.getSchemaSnapshot("smoke-schema-pending"), null);

  console.log("PostgresMetadataStore smoke test: ALL PASSED");
} finally {
  await pool
    .query("DELETE FROM sensitive_approvals WHERE session_id LIKE 'smoke-%'")
    .catch(() => {});
  await pool.query("DELETE FROM query_history WHERE session_id LIKE 'smoke-%'").catch(() => {});
  await pool.query("DELETE FROM generated_queries WHERE session_id LIKE 'smoke-%'").catch(() => {});
  await pool.query("DELETE FROM schema_snapshots WHERE session_id LIKE 'smoke-%'").catch(() => {});
  await pool.query("DELETE FROM sessions WHERE session_id LIKE 'smoke-%'").catch(() => {});
  await pool.end();
}
