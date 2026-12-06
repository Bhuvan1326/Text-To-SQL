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
      store.deleteSensitiveApprovalsForSession(dir.sessionId);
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
  app.store.deleteSensitiveApprovalsForSession(sessionId);
  app.store.deleteHistoryForSession(sessionId);
  app.store.deleteSession(sessionId);
  void app.connections?.disconnect(sessionId).catch(() => undefined);
}
