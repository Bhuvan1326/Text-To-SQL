import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { SqlEngineClient } from "../lib/sql-engine-client.js";
import { WorkspaceManager } from "../workspace/workspace-manager.js";

declare module "fastify" {
  interface FastifyInstance {
    workspace: WorkspaceManager;
    sqlEngine: SqlEngineClient;
  }
}

const servicesPlugin: FastifyPluginAsync = async (app) => {
  app.decorate("workspace", new WorkspaceManager(app.config.WORKSPACE_ROOT));
  app.decorate("sqlEngine", new SqlEngineClient(app.config.SQL_ENGINE_URL));
};

export default fp(servicesPlugin, { name: "services", dependencies: ["config"] });
