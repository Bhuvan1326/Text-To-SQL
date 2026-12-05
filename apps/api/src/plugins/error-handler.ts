import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { AppError, ErrorCode } from "../lib/errors.js";
import { fail } from "../lib/response.js";

/**
 * Single place where errors become HTTP responses. This is a deliberate
 * security control (docs/THREAT_MODEL.md T10): no stack trace, internal
 * file path, DB connection string, or upstream provider payload is ever
 * forwarded to the client. Everything else is logged server-side with the
 * request ID for correlation.
 */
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

    // Fastify schema-validation errors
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

    // @fastify/rate-limit throws a plain Error with statusCode:429, not a
    // typed class. Map it to the documented RATE_LIMITED contract instead of
    // letting it fall through to the generic 500 branch below.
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

    // Unknown/unexpected error — log full detail server-side only.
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
