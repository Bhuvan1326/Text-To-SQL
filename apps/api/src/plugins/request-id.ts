import { randomUUID } from "node:crypto";

import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

declare module "fastify" {
  interface FastifyRequest {
    requestId: string;
  }
}

/**
 * Every response includes an `x-request-id` header and every JSON payload
 * (see error-handler.ts / response envelope helpers) includes the same ID,
 * so a user-reported issue can be correlated with server logs without ever
 * needing to share sensitive request content.
 */
const requestIdPlugin: FastifyPluginAsync = async (app) => {
  app.addHook("onRequest", async (request, reply) => {
    const incoming = request.headers["x-request-id"];
    const id = typeof incoming === "string" && incoming.length > 0 ? incoming : randomUUID();
    request.requestId = id;
    reply.header("x-request-id", id);
  });
};

export default fp(requestIdPlugin, { name: "request-id" });
