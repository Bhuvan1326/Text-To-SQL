import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { ConnectionManager } from "../connections/connection-manager.js";
import { SqlEngineClient } from "../lib/sql-engine-client.js";
import { WorkspaceManager } from "../workspace/workspace-manager.js";

declare module "fastify" {
  interface FastifyInstance {
    workspace: WorkspaceManager;
    sqlEngine: SqlEngineClient;
    connections: ConnectionManager;
  }
}

const servicesPlugin: FastifyPluginAsync = async (app) => {
  app.decorate("workspace", new WorkspaceManager(app.config.WORKSPACE_ROOT));
  app.decorate("sqlEngine", new SqlEngineClient(app.config.SQL_ENGINE_URL));
  app.decorate(
    "connections",
    new ConnectionManager(
      app.config.MAX_CONCURRENT_DB_CONNECTIONS,
      app.config.DB_CONNECTION_IDLE_TIMEOUT_MINUTES * 60_000
    )
  );
};

export default fp(servicesPlugin, { name: "services", dependencies: ["config"] });
