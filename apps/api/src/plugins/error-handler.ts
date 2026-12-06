import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { AppError, ErrorCode } from "../lib/errors.js";
import { fail } from "../lib/response.js";

const errorHandlerPlugin: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, request, reply) => {
    const requestId = request.requestId ?? "unknown";

    if (error instanceof AppError) {
      request.log.warn({ requestId, code: error.code }, error.message);
      reply
        .status(error.statusCode)
        .send(fail(requestId, error.code, error.message, error.details));
      return;
    }

    if ((error as { validation?: unknown }).validation) {
      request.log.warn({ requestId }, "request validation failed");
      reply
        .status(400)
        .send(
          fail(
            requestId,
            ErrorCode.VALIDATION_ERROR,
            "The request did not match the expected format."
          )
        );
      return;
    }

    if ((error as { statusCode?: number }).statusCode === 429) {
      request.log.warn({ requestId }, "rate limit exceeded");
      const retryAfter = reply.getHeader("retry-after") ?? null;
      reply.status(429).send(
        fail(
          requestId,
          ErrorCode.RATE_LIMITED,
          "Too many requests. Please slow down and try again shortly.",
          {
            retryAfterSeconds: retryAfter
          }
        )
      );
      return;
    }

    request.log.error({ requestId, err: error }, "unhandled error");
    reply
      .status(500)
      .send(fail(requestId, ErrorCode.INTERNAL_ERROR, "Something went wrong. Please try again."));
  });

  app.setNotFoundHandler((request, reply) => {
    const requestId = request.requestId ?? "unknown";
    reply
      .status(404)
      .send(fail(requestId, ErrorCode.NOT_FOUND, "The requested resource was not found."));
  });
};

export default fp(errorHandlerPlugin, { name: "error-handler", dependencies: ["request-id"] });
