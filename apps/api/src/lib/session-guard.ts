import type { FastifyInstance } from "fastify";

import type { SchemaSnapshotRecord, SessionRecord } from "../store/metadata-store.js";

import { AppError, ErrorCode } from "./errors.js";
import { purgeSessionMetadata } from "./session-reaper.js";

export async function requireActiveSession(
  app: FastifyInstance,
  sessionId: string
): Promise<SessionRecord> {
  const session = await app.store.getSession(sessionId);
  if (!session) {
    throw new AppError(ErrorCode.SESSION_EXPIRED, "Session not found or has expired.");
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await purgeSessionMetadata(app, session.sessionId);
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

export async function requireSchemaSnapshot(
  app: FastifyInstance,
  schemaId: string,
  sessionId: string
): Promise<SchemaSnapshotRecord> {
  const snapshot = await app.store.getSchemaSnapshot(schemaId);
  if (!snapshot || snapshot.sessionId !== sessionId) {
    throw new AppError(ErrorCode.SCHEMA_NOT_FOUND, "No schema has been provided for this session.");
  }
  return snapshot;
}
