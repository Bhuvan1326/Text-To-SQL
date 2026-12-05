import type { FastifyInstance } from "fastify";

import type { SchemaSnapshotRecord, SessionRecord } from "../store/metadata-store.js";

import { AppError, ErrorCode } from "./errors.js";
import { purgeSessionMetadata } from "./session-reaper.js";

/**
 * Single source of truth for "is this session still usable." Every route
 * that accepts a sessionId MUST go through this rather than calling
 * `app.store.getSession` directly, so expiry is enforced consistently
 * everywhere (previously, `expiresAt`/`retentionDeadline` was recorded and
 * shown to the user but never actually checked anywhere — a session never
 * expired in practice, which contradicts the advertised retention
 * deadline and the privacy-first "temporary by default" design goal).
 */
export function requireActiveSession(app: FastifyInstance, sessionId: string): SessionRecord {
  const session = app.store.getSession(sessionId);
  if (!session) {
    throw new AppError(ErrorCode.SESSION_EXPIRED, "Session not found or has expired.");
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    // Treat an expired session as if it no longer exists: purge its
    // metadata AND its uploaded files now, rather than waiting for an
    // explicit DELETE. (BUG-004: this path used to purge only metadata,
    // leaving the uploaded database on disk.) The file delete is async;
    // it is fire-and-forget here because this guard is synchronous, and
    // the periodic reaper (lib/session-reaper.ts) retries any failure.
    purgeSessionMetadata(app, session.sessionId);
    void app.workspace.deleteSessionWorkspace(session.sessionId).catch((err: unknown) => {
      app.log.error(
        { err, sessionId: session.sessionId },
        "failed to delete expired session workspace"
      );
    });
    throw new AppError(ErrorCode.SESSION_EXPIRED, "Session not found or has expired.");
  }
  return session;
}

export function requireSchemaSnapshot(
  app: FastifyInstance,
  schemaId: string,
  sessionId: string
): SchemaSnapshotRecord {
  const snapshot = app.store.getSchemaSnapshot(schemaId);
  if (!snapshot || snapshot.sessionId !== sessionId) {
    throw new AppError(ErrorCode.SCHEMA_NOT_FOUND, "No schema has been provided for this session.");
  }
  return snapshot;
}
