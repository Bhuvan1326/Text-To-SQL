import { randomUUID } from "node:crypto";

import { createSessionRequestSchema } from "@querypilot/shared";
import type { FastifyPluginAsync } from "fastify";

import { AppError, ErrorCode } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireActiveSession } from "../lib/session-guard.js";
import { computeMode, type SessionRecord } from "../store/metadata-store.js";

const sessionRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/sessions", async (request, reply) => {
    const parsed = createSessionRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "Invalid session creation request.",
        parsed.error.flatten()
      );
    }

    const now = new Date();
    const expires = new Date(now.getTime() + app.config.SESSION_TTL_HOURS * 60 * 60 * 1000);

    const session: SessionRecord = {
      sessionId: randomUUID(),
      locale: parsed.data.locale,
      dialect: null,
      schemaId: null,
      executionAllowed: false,
      privacy: {
        cloudAiEnabled: app.config.DEFAULT_CLOUD_AI_ENABLED,
        localModelEnabled: false,
        saveQueryHistory: app.config.DEFAULT_SAVE_QUERY_HISTORY,
        saveUploadedDatabase: app.config.DEFAULT_SAVE_UPLOADED_DATABASE,
        allowTelemetry: app.config.DEFAULT_ALLOW_TELEMETRY
      },
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      workspaceDir: null
    };

    app.store.createSession(session);
    reply.status(201).send(ok(request.requestId, toSessionView(session)));
  });

  app.get<{ Params: { id: string } }>("/api/sessions/:id", async (request, reply) => {
    const session = requireActiveSession(app, request.params.id);
    reply.send(ok(request.requestId, toSessionView(session)));
  });

  app.delete<{ Params: { id: string } }>("/api/sessions/:id", async (request, reply) => {
    const session = requireActiveSession(app, request.params.id);

    // Order matters: remove metadata first, then the on-disk workspace,
    // so a failure partway through never leaves the metadata store
    // pointing at a workspace that no longer exists.
    app.store.deleteGeneratedQueriesForSession(session.sessionId);
    app.store.deleteSchemaForSession(session.sessionId);
    app.store.deletePendingSchemasForSession(session.sessionId);
    app.store.deleteHistoryForSession(session.sessionId);
    app.store.deleteSession(session.sessionId);
    await app.workspace.deleteSessionWorkspace(session.sessionId);

    reply.status(204).send();
  });
};

function toSessionView(session: SessionRecord) {
  return {
    sessionId: session.sessionId,
    mode: computeMode(session),
    dialect: session.dialect,
    databaseConnected: session.executionAllowed,
    schemaAvailable: session.schemaId !== null,
    executionAllowed: session.executionAllowed,
    cloudAiEnabled: session.privacy.cloudAiEnabled,
    localModelEnabled: session.privacy.localModelEnabled,
    retentionDeadline: session.expiresAt,
    createdAt: session.createdAt,
    privacy: session.privacy
  };
}

export default sessionRoutes;
