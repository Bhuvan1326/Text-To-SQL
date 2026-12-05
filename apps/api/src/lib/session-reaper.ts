import type { FastifyInstance } from "fastify";

/** An orphan directory must be at least this old before it's deleted, to avoid racing a session that is mid-upload. */
const ORPHAN_GRACE_MS = 60_000;

export interface ReapResult {
  expiredSessions: number;
  orphanedWorkspaces: number;
  cappedWorkspaces: number;
}

/**
 * Enforces the retention promises QueryPilot makes to users:
 *
 *  1. Expired sessions lose ALL their data — metadata AND uploaded files.
 *     (Previously expiry was only detected lazily when a client touched
 *     the session, and only metadata was purged: BUG-004, uploaded
 *     database files stayed on disk after "expiry" and an abandoned
 *     session was never cleaned at all.)
 *  2. Workspace directories with no live session (e.g. left over after an
 *     API restart wiped the in-memory store) are deleted.
 *  3. WORKSPACE_TTL_HOURS (documented in infra/.env.example as "temp
 *     workspace files are deleted after this many hours regardless of
 *     session state") is actually honored — it was previously validated
 *     by env.ts but never read anywhere (BUG-005). A session that loses
 *     its files this way reverts to "no database attached".
 *
 * Takes `now` as a parameter so it is deterministic to test.
 */
export async function reapExpiredSessions(
  app: FastifyInstance,
  now: number = Date.now()
): Promise<ReapResult> {
  const result: ReapResult = { expiredSessions: 0, orphanedWorkspaces: 0, cappedWorkspaces: 0 };
  const store = app.store;
  const workspaceCapMs = app.config.WORKSPACE_TTL_HOURS * 3_600_000;

  for (const session of store.listSessions()) {
    if (new Date(session.expiresAt).getTime() <= now) {
      purgeSessionMetadata(app, session.sessionId);
      await app.workspace.deleteSessionWorkspace(session.sessionId);
      result.expiredSessions++;
    }
  }

  for (const dir of await app.workspace.listSessionDirs()) {
    const session = store.getSession(dir.sessionId);
    const ageMs = now - dir.mtimeMs;

    if (!session) {
      if (ageMs >= ORPHAN_GRACE_MS) {
        await app.workspace.deleteSessionWorkspace(dir.sessionId);
        result.orphanedWorkspaces++;
      }
      continue;
    }

    if (ageMs >= workspaceCapMs) {
      await app.workspace.deleteSessionWorkspace(dir.sessionId);
      store.deleteSchemaForSession(dir.sessionId);
      store.deletePendingSchemasForSession(dir.sessionId);
      store.updateSession(dir.sessionId, {
        schemaId: null,
        executionAllowed: false,
        workspaceDir: null
      });
      result.cappedWorkspaces++;
    }
  }

  return result;
}

export function purgeSessionMetadata(app: FastifyInstance, sessionId: string): void {
  app.store.deleteGeneratedQueriesForSession(sessionId);
  app.store.deleteSchemaForSession(sessionId);
  app.store.deletePendingSchemasForSession(sessionId);
  app.store.deleteHistoryForSession(sessionId);
  app.store.deleteSession(sessionId);
}
