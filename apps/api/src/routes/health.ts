import type { FastifyPluginAsync } from "fastify";

import { ok } from "../lib/response.js";

/**
 * /health  — liveness only. No dependency checks. Must respond fast even
 *            if Postgres or the sql-engine is briefly unavailable, so
 *            orchestrators don't kill a container that's merely waiting on
 *            a dependency to recover.
 * /ready   — readiness. Checks Postgres connectivity and sql-engine
 *            reachability; used by Docker healthchecks / load balancers to
 *            decide whether to route traffic to this instance.
 */
const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/health", async (request, reply) => {
    reply.send(ok(request.requestId, { status: "alive", timestamp: new Date().toISOString() }));
  });

  app.get("/ready", async (request, reply) => {
    const checks: Record<string, "ok" | "error"> = {};

    // Postgres check
    try {
      await app.pg.query("SELECT 1");
      checks.database = "ok";
    } catch {
      checks.database = "error";
    }

    // sql-engine check
    try {
      const res = await fetch(new URL("/health", app.config.SQL_ENGINE_URL), {
        signal: AbortSignal.timeout(2000)
      });
      checks.sqlEngine = res.ok ? "ok" : "error";
    } catch {
      checks.sqlEngine = "error";
    }

    const allOk = Object.values(checks).every((v) => v === "ok");
    reply
      .status(allOk ? 200 : 503)
      .send(ok(request.requestId, { status: allOk ? "ready" : "not_ready", checks }));
  });
};

export default healthRoutes;
