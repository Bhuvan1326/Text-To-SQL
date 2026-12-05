import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { AppError, ErrorCode } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireActiveSession } from "../lib/session-guard.js";

/**
 * These settings are not decorative — see isCloudProvider()/the
 * cloudAiEnabled check in routes/query.ts, which was added alongside
 * this route specifically because the toggle previously had no effect on
 * generation at all (docs/REMAINING_IMPLEMENTATION_AUDIT.md).
 */
const settingsRoutes: FastifyPluginAsync = async (app) => {
  const getQuerySchema = z.object({ sessionId: z.string().uuid() });

  app.get("/api/settings", async (request, reply) => {
    const parsed = getQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "A sessionId query parameter is required.");
    }
    const session = requireActiveSession(app, parsed.data.sessionId);

    reply.send(
      ok(request.requestId, {
        privacy: session.privacy,
        app: { defaultDialect: session.dialect ?? "sqlite" }
      })
    );
  });

  const patchBodySchema = z.object({
    sessionId: z.string().uuid(),
    privacy: z
      .object({
        cloudAiEnabled: z.boolean().optional(),
        localModelEnabled: z.boolean().optional(),
        saveQueryHistory: z.boolean().optional(),
        saveUploadedDatabase: z.boolean().optional(),
        allowTelemetry: z.boolean().optional()
      })
      .partial()
  });

  app.patch("/api/settings", async (request, reply) => {
    const parsed = patchBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "Invalid settings payload.");
    }
    const { sessionId, privacy } = parsed.data;
    const session = requireActiveSession(app, sessionId);

    const updated = app.store.updateSession(sessionId, {
      privacy: { ...session.privacy, ...privacy }
    });
    if (!updated) {
      throw new AppError(ErrorCode.SESSION_EXPIRED, "Session not found or has expired.");
    }

    reply.send(
      ok(request.requestId, {
        privacy: updated.privacy,
        app: { defaultDialect: updated.dialect ?? "sqlite" }
      })
    );
  });
};

export default settingsRoutes;
