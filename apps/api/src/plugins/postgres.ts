import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";
import { Pool } from "pg";

declare module "fastify" {
  interface FastifyInstance {
    pg: Pool;
  }
}

/**
 * This pool is used exclusively for QueryPilot's own application metadata
 * (sessions, schema snapshots, opt-in history, settings, audit events) —
 * see docs/ARCHITECTURE.md §5. It is never used to run a user's generated
 * or uploaded queries; that goes through packages/database-adapters with
 * separate, per-session, least-privilege connections.
 */
const postgresPlugin: FastifyPluginAsync = async (app) => {
  const pool = new Pool({ connectionString: app.config.DATABASE_URL, max: 10 });

  pool.on("error", (err) => {
    // Idle client errors must not crash the process, but must be logged.
    app.log.error({ err }, "unexpected postgres pool error");
  });

  app.decorate("pg", pool);
  app.addHook("onClose", async () => {
    await pool.end();
  });
};

export default fp(postgresPlugin, { name: "postgres", dependencies: ["config"] });
