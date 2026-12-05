import { randomUUID } from "node:crypto";

import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { AppError, ErrorCode } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireActiveSession } from "../lib/session-guard.js";
import type { QueryHistoryRecord } from "../store/metadata-store.js";

/**
 * Query history is opt-in and off by default (product spec §21:
 * "Respect: Save query history = OFF. When disabled, do not persist
 * history."). POST refuses to save anything for a session that hasn't
 * enabled it — this is enforced here, not just documented, and covered
 * by a dedicated test (docs/REMAINING_IMPLEMENTATION_AUDIT.md).
 *
 * A history entry never stores raw result rows or anything about an
 * uploaded database file — only the question, the generated query text,
 * and its explanation (see QueryHistoryRecord's doc comment).
 */
const historyRoutes: FastifyPluginAsync = async (app) => {
  const listQuerySchema = z.object({
    sessionId: z.string().uuid(),
    page: z.coerce.number().int().min(0).default(0),
    pageSize: z.coerce.number().int().min(1).max(100).default(20)
  });

  app.get("/api/history", async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "Invalid history query parameters.");
    }
    const { sessionId, page, pageSize } = parsed.data;
    requireActiveSession(app, sessionId);

    const { entries, total } = app.store.listHistoryForSession(sessionId, page, pageSize);
    reply.send(ok(request.requestId, { entries, total, page, pageSize }));
  });

  const saveBodySchema = z.object({
    sessionId: z.string().uuid(),
    queryId: z.string().uuid()
  });

  app.post("/api/history", async (request, reply) => {
    const parsed = saveBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "sessionId and queryId are required.");
    }
    const { sessionId, queryId } = parsed.data;
    const session = requireActiveSession(app, sessionId);

    if (!session.privacy.saveQueryHistory) {
      throw new AppError(
        ErrorCode.HISTORY_DISABLED,
        "Query history is disabled for this session. Enable it in Privacy settings first."
      );
    }

    const generated = app.store.getGeneratedQuery(queryId);
    if (!generated || generated.sessionId !== sessionId) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        "No generated query found with that ID for this session."
      );
    }
    if (!generated.result.query) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "Only a successfully generated query can be saved."
      );
    }

    const entry: QueryHistoryRecord = {
      historyId: randomUUID(),
      sessionId,
      queryId,
      question: generated.question,
      dialect: generated.result.dialect,
      query: generated.result.query,
      explanation: generated.result.explanation,
      createdAt: new Date().toISOString()
    };
    app.store.saveHistoryEntry(entry);

    reply.status(201).send(ok(request.requestId, entry));
  });

  app.delete<{ Params: { id: string }; Querystring: { sessionId?: string } }>(
    "/api/history/:id",
    async (request, reply) => {
      const sessionId = request.query.sessionId;
      if (!sessionId) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, "A sessionId query parameter is required.");
      }
      requireActiveSession(app, sessionId);

      const entry = app.store.getHistoryEntry(request.params.id);
      if (!entry || entry.sessionId !== sessionId) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          "No history entry found with that ID for this session."
        );
      }
      app.store.deleteHistoryEntry(request.params.id);

      reply.status(204).send();
    }
  );
};

export default historyRoutes;
