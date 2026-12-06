import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";
import { Pool } from "pg";

declare module "fastify" {
  interface FastifyInstance {
    pg: Pool;
  }
}

const postgresPlugin: FastifyPluginAsync = async (app) => {
  const pool = new Pool({ connectionString: app.config.DATABASE_URL, max: 10 });

  pool.on("error", (err) => {
    app.log.error({ err }, "unexpected postgres pool error");
  });

  app.decorate("pg", pool);
  app.addHook("onClose", async () => {
    await pool.end();
  });
};

export default fp(postgresPlugin, { name: "postgres", dependencies: ["config"] });
