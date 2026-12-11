import type { FastifyPluginAsync } from "fastify";

import { ok } from "../lib/response.js";

const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/health", async (request, reply) => {
    reply.send(ok(request.requestId, { status: "alive", timestamp: new Date().toISOString() }));
  });

  app.get("/ready", async (request, reply) => {
    const checks: Record<string, "ok" | "error" | "skipped_memory_store"> = {};

    if (app.config.METADATA_STORE === "postgres") {
      try {
        await app.pg.query("SELECT 1");
        checks.database = "ok";
      } catch {
        checks.database = "error";
      }
    } else {
      checks.database = "skipped_memory_store";
    }

    try {
      const res = await fetch(new URL("/health", app.config.SQL_ENGINE_URL), {
        signal: AbortSignal.timeout(2000)
      });
      checks.sqlEngine = res.ok ? "ok" : "error";
    } catch {
      checks.sqlEngine = "error";
    }

    const allOk = Object.values(checks).every((v) => v === "ok" || v === "skipped_memory_store");
    reply
      .status(allOk ? 200 : 503)
      .send(ok(request.requestId, { status: allOk ? "ready" : "not_ready", checks }));
  });
};

export default healthRoutes;
