import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { loadEnv, type Env } from "../env.js";

declare module "fastify" {
  interface FastifyInstance {
    config: Env;
  }
}

const configPlugin: FastifyPluginAsync = async (app) => {
  app.decorate("config", loadEnv());
};

export default fp(configPlugin, { name: "config" });
