import type { FastifyInstance, FastifyRequest } from "fastify";

import type { SchemaSnapshotRecord, SessionRecord } from "../store/metadata-store.js";

import { getAuthUser } from "./auth.js";
import { AppError, ErrorCode } from "./errors.js";
import { purgeSessionMetadata } from "./session-reaper.js";

export async function requireActiveSession(
  app: FastifyInstance,
  sessionId: string,
  request: FastifyRequest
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
  // Sessions created while authenticated are owned by that account: a valid
  // session UUID alone must not grant access to another user. Foreign-owned
  // sessions report as expired so their existence is not disclosed.
  // Anonymous sessions (userId null) keep the capability-UUID model.
  if (session.userId !== null) {
    const authUser = await getAuthUser(app, request);
    if (authUser?.userId !== session.userId) {
      throw new AppError(ErrorCode.SESSION_EXPIRED, "Session not found or has expired.");
    }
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
