import { randomUUID } from "node:crypto";

import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { AppError, ErrorCode } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireActiveSession } from "../lib/session-guard.js";
import type { QueryHistoryRecord } from "../store/metadata-store.js";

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
    await requireActiveSession(app, sessionId, request);

    const { entries, total } = await app.store.listHistoryForSession(sessionId, page, pageSize);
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
    const session = await requireActiveSession(app, sessionId, request);

    if (!session.privacy.saveQueryHistory) {
      throw new AppError(
        ErrorCode.HISTORY_DISABLED,
        "Query history is disabled for this session. Enable it in Privacy settings first."
      );
    }

    const generated = await app.store.getGeneratedQuery(queryId);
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
    await app.store.saveHistoryEntry(entry);

    reply.status(201).send(ok(request.requestId, entry));
  });

  app.delete<{ Params: { id: string }; Querystring: { sessionId?: string } }>(
    "/api/history/:id",
    async (request, reply) => {
      const sessionId = request.query.sessionId;
      if (!sessionId) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, "A sessionId query parameter is required.");
      }
      await requireActiveSession(app, sessionId, request);

      const entry = await app.store.getHistoryEntry(request.params.id);
      if (!entry || entry.sessionId !== sessionId) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          "No history entry found with that ID for this session."
        );
      }
      await app.store.deleteHistoryEntry(request.params.id);

      reply.status(204).send();
    }
  );
};

export default historyRoutes;
