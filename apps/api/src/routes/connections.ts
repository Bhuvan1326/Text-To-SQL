import { randomUUID } from "node:crypto";

import {
  activateConnectionSchemaRequestSchema,
  createConnectionRequestSchema,
  listConnectionObjectsQuerySchema,
  testConnectionRequestSchema
} from "@text-to-sql/shared";
import type { FastifyPluginAsync } from "fastify";

import { mapAdapterError } from "../connections/connection-manager.js";
import { AppError, ErrorCode } from "../lib/errors.js";
import { sessionAwareRateLimitKey } from "../lib/rate-limit-key.js";
import { ok } from "../lib/response.js";
import { requireActiveSession } from "../lib/session-guard.js";
import type { SchemaSnapshotRecord } from "../store/metadata-store.js";

const connectionRoutes: FastifyPluginAsync = async (app) => {
  const connectRateLimit = {
    rateLimit: {
      max: app.config.RATE_LIMIT_UPLOAD_PER_MINUTE,
      timeWindow: "1 minute" as const,
      hook: "preHandler" as const,
      keyGenerator: sessionAwareRateLimitKey
    }
  };

  app.post("/api/connections/test", { config: connectRateLimit }, async (request, reply) => {
    const parsed = testConnectionRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "Invalid connection test request.",
        parsed.error.flatten()
      );
    }
    try {
      await app.connections.test(parsed.data.config);
      app.metrics.inc("qp_db_connection_attempts_total", {
        dialect: parsed.data.config.dialect,
        result: "ok",
        op: "test"
      });
    } catch (err) {
      app.metrics.inc("qp_db_connection_attempts_total", {
        dialect: parsed.data.config.dialect,
        result: "error",
        op: "test"
      });
      throw err;
    }
    reply.send(ok(request.requestId, { ok: true }));
  });

  app.post("/api/connections", { config: connectRateLimit }, async (request, reply) => {
    const parsed = createConnectionRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "Invalid connection request.",
        parsed.error.flatten()
      );
    }
    const { sessionId, config } = parsed.data;
    await requireActiveSession(app, sessionId, request);

    try {
      const status = await app.connections.connect(sessionId, config);
      app.metrics.inc("qp_db_connection_attempts_total", {
        dialect: config.dialect,
        result: "ok",
        op: "connect"
      });
      reply.status(201).send(ok(request.requestId, status));
    } catch (err) {
      app.metrics.inc("qp_db_connection_attempts_total", {
        dialect: config.dialect,
        result: "error",
        op: "connect"
      });
      throw err;
    }
  });

  app.get<{ Params: { sessionId: string } }>(
    "/api/connections/:sessionId",
    async (request, reply) => {
      await requireActiveSession(app, request.params.sessionId, request);
      const status = app.connections.status(request.params.sessionId);
      if (!status) {
        throw new AppError(ErrorCode.NOT_FOUND, "No active database connection for this session.");
      }
      reply.send(ok(request.requestId, status));
    }
  );

  app.delete<{ Params: { sessionId: string } }>(
    "/api/connections/:sessionId",
    async (request, reply) => {
      const session = await requireActiveSession(app, request.params.sessionId, request);
      await app.connections.disconnect(session.sessionId);

      if (session.schemaId) {
        const snapshot = await app.store.getSchemaSnapshot(session.schemaId);
        if (snapshot?.sourceType === "remote_connection") {
          await app.store.updateSession(session.sessionId, { executionAllowed: false });
        }
      }
      reply.status(204).send();
    }
  );

  app.get<{ Params: { sessionId: string } }>(
    "/api/connections/:sessionId/objects",
    async (request, reply) => {
      await requireActiveSession(app, request.params.sessionId, request);
      const parsed = listConnectionObjectsQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid objects query.",
          parsed.error.flatten()
        );
      }
      const objects = await app.connections.listObjects(
        request.params.sessionId,
        parsed.data.kind,
        parsed.data.parent
      );
      reply.send(ok(request.requestId, { objects }));
    }
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/connections/:sessionId/schema",
    { config: connectRateLimit },
    async (request, reply) => {
      const parsed = activateConnectionSchemaRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid schema activation request.",
          parsed.error.flatten()
        );
      }
      const session = await requireActiveSession(app, request.params.sessionId, request);
      const { schema, collection, database } = parsed.data;

      const managed = app.connections.get(session.sessionId);
      if (!managed) {
        throw new AppError(ErrorCode.NOT_FOUND, "No active database connection for this session.");
      }

      if (managed.connection.scope || schema || database) {
        managed.connection.scope = {
          ...(managed.connection.scope ?? {}),
          ...(schema ? { schema } : {}),
          ...(database ? { database } : {})
        };
      }

      let tables;
      try {
        tables = await managed.adapter.extractSchema(managed.connection);
      } catch (err) {
        throw mapAdapterError(err);
      }

      if (collection && managed.connection.dialect === "mongodb") {
        tables = tables.filter((t) => t.name === collection);
      }
      if (tables.length === 0) {
        throw new AppError(
          ErrorCode.SCHEMA_NOT_FOUND,
          "The connection returned no tables or collections to introspect."
        );
      }

      const snapshot: SchemaSnapshotRecord = {
        schemaId: randomUUID(),
        sessionId: session.sessionId,
        dialect: managed.connection.dialect,
        sourceType: "remote_connection",
        tables,
        sqliteFilePath: null,
        createdAt: new Date().toISOString()
      };
      await app.store.saveSchemaSnapshot(snapshot);
      await app.store.updateSession(session.sessionId, {
        schemaId: snapshot.schemaId,
        dialect: managed.connection.dialect,
        executionAllowed: true
      });

      reply.send(
        ok(request.requestId, {
          schemaId: snapshot.schemaId,
          sourceType: snapshot.sourceType,
          dialect: snapshot.dialect,
          tables: snapshot.tables,
          warnings: []
        })
      );
    }
  );
};

export default connectionRoutes;
