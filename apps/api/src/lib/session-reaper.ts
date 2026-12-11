import type { FastifyInstance } from "fastify";

const ORPHAN_GRACE_MS = 60_000;

export interface ReapResult {
  expiredSessions: number;
  orphanedWorkspaces: number;
  cappedWorkspaces: number;
}

export async function reapExpiredSessions(
  app: FastifyInstance,
  now: number = Date.now()
): Promise<ReapResult> {
  const result: ReapResult = { expiredSessions: 0, orphanedWorkspaces: 0, cappedWorkspaces: 0 };
  const store = app.store;
  const workspaceCapMs = app.config.WORKSPACE_TTL_HOURS * 3_600_000;

  for (const session of await store.listSessions()) {
    if (new Date(session.expiresAt).getTime() <= now) {
      await purgeSessionMetadata(app, session.sessionId);
      await app.workspace.deleteSessionWorkspace(session.sessionId);
      result.expiredSessions++;
    }
  }

  for (const dir of await app.workspace.listSessionDirs()) {
    const session = await store.getSession(dir.sessionId);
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
      await store.deleteSchemaForSession(dir.sessionId);
      await store.deletePendingSchemasForSession(dir.sessionId);
      await store.deleteSensitiveApprovalsForSession(dir.sessionId);
      await store.updateSession(dir.sessionId, {
        schemaId: null,
        executionAllowed: false,
        workspaceDir: null
      });
      result.cappedWorkspaces++;
    }
  }

  return result;
}

export async function purgeSessionMetadata(app: FastifyInstance, sessionId: string): Promise<void> {
  await app.store.deleteGeneratedQueriesForSession(sessionId);
  await app.store.deleteSchemaForSession(sessionId);
  await app.store.deletePendingSchemasForSession(sessionId);
  await app.store.deleteSensitiveApprovalsForSession(sessionId);
  await app.store.deleteHistoryForSession(sessionId);
  await app.store.deleteSession(sessionId);
  void app.connections?.disconnect(sessionId).catch(() => undefined);
}
