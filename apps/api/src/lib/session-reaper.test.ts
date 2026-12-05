import { existsSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { __resetEnvCacheForTests } from "../env.js";
import { buildServer } from "../server.js";

import { reapExpiredSessions } from "./session-reaper.js";

/**
 * BUG-004: an expired session's uploaded database file stayed on disk
 * (only store metadata was purged, and only lazily when the session was
 * touched again). BUG-005: WORKSPACE_TTL_HOURS was validated but never
 * read. Hermetic: writes files via the workspace manager directly, no
 * sql-engine needed.
 */
describe("session reaper / retention enforcement", () => {
  let app: FastifyInstance;
  let root: string;

  beforeAll(async () => {
    root = mkdtempSync(path.join(tmpdir(), "qp-reaper-"));
    __resetEnvCacheForTests();
    process.env.LLM_PROVIDER = "mock";
    process.env.WORKSPACE_ROOT = root;
    process.env.WORKSPACE_TTL_HOURS = "6";
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    rmSync(root, { recursive: true, force: true });
    delete process.env.WORKSPACE_ROOT;
    delete process.env.WORKSPACE_TTL_HOURS;
    __resetEnvCacheForTests();
  });

  async function sessionWithFile(): Promise<{ sessionId: string; filePath: string }> {
    const res = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    const sessionId = res.json().data.sessionId as string;
    const filePath = await app.workspace.writeFile(sessionId, Buffer.from("fake-db"), "sqlite");
    app.store.updateSession(sessionId, {
      executionAllowed: true,
      workspaceDir: path.dirname(filePath)
    });
    return { sessionId, filePath };
  }

  it("deletes the uploaded file AND metadata when a session has expired", async () => {
    const { sessionId, filePath } = await sessionWithFile();
    expect(existsSync(filePath)).toBe(true);

    const farFuture = Date.now() + 24 * 3_600_000;
    const result = await reapExpiredSessions(app, farFuture);

    expect(result.expiredSessions).toBeGreaterThanOrEqual(1);
    expect(existsSync(filePath)).toBe(false);
    expect(app.store.getSession(sessionId)).toBeNull();
  });

  it("does not touch a live session's files before its retention cap", async () => {
    const { sessionId, filePath } = await sessionWithFile();
    await reapExpiredSessions(app, Date.now() + 60_000);
    expect(existsSync(filePath)).toBe(true);
    expect(app.store.getSession(sessionId)).not.toBeNull();
  });

  it("deletes orphaned workspaces (no live session) once past the grace period, not before", async () => {
    const orphanId = "00000000-0000-4000-8000-000000000abc";
    const filePath = await app.workspace.writeFile(orphanId, Buffer.from("orphan"), "sqlite");

    await reapExpiredSessions(app, Date.now()); // within grace: keep
    expect(existsSync(filePath)).toBe(true);

    await reapExpiredSessions(app, Date.now() + 5 * 60_000);
    expect(existsSync(filePath)).toBe(false);
  });

  it("honors WORKSPACE_TTL_HOURS: files past the cap are deleted and the session reverts to no-database", async () => {
    const { sessionId, filePath } = await sessionWithFile();
    // Age the directory 7h into the past (cap is 6h) while the 12h session TTL is still valid.
    const past = (Date.now() - 7 * 3_600_000) / 1000;
    utimesSync(path.dirname(filePath), past, past);

    const result = await reapExpiredSessions(app, Date.now());

    expect(result.cappedWorkspaces).toBeGreaterThanOrEqual(1);
    expect(existsSync(filePath)).toBe(false);
    const session = app.store.getSession(sessionId);
    expect(session).not.toBeNull();
    expect(session?.executionAllowed).toBe(false);
    expect(session?.schemaId).toBeNull();
  });

  it("lazy expiry (touching an expired session via the API) also removes the file from disk", async () => {
    const { sessionId, filePath } = await sessionWithFile();
    // Force this one session to be expired without waiting.
    app.store.updateSession(sessionId, { expiresAt: new Date(Date.now() - 1000).toISOString() });

    const res = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(res.statusCode).toBe(401);

    await new Promise((r) => setTimeout(r, 100)); // allow the async delete to finish
    expect(existsSync(filePath)).toBe(false);
  });
});
