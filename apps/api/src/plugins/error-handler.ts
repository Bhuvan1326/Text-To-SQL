import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { AppError, ErrorCode } from "../lib/errors.js";
import { fail } from "../lib/response.js";

const errorHandlerPlugin: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, request, reply) => {
    const requestId = request.requestId ?? "unknown";

    if (error instanceof AppError) {
      app.metrics.inc("qp_api_errors_total", { code: error.code });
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

    const frameworkStatus = (error as { statusCode?: number }).statusCode;
    if (typeof frameworkStatus === "number" && frameworkStatus >= 400 && frameworkStatus < 500) {
      const isRateLimited = frameworkStatus === 429;
      const isTooLarge = frameworkStatus === 413;
      const code = isTooLarge
        ? ErrorCode.RESULT_TOO_LARGE
        : isRateLimited
          ? ErrorCode.RATE_LIMITED
          : ErrorCode.VALIDATION_ERROR;
      app.metrics.inc("qp_api_errors_total", { code });
      if (isRateLimited) {
        app.metrics.inc("qp_rate_limit_rejections_total", {
          route: request.routeOptions?.url ?? "unmatched"
        });
      }
      const message = isTooLarge
        ? "The request body is too large."
        : isRateLimited
          ? "Too many requests. Please slow down and try again shortly."
          : "The request could not be processed.";
      request.log.warn({ requestId, statusCode: frameworkStatus }, "request rejected");
      const details = isRateLimited
        ? { retryAfterSeconds: reply.getHeader("retry-after") ?? null }
        : null;
      reply.status(frameworkStatus).send(fail(requestId, code, message, details));
      return;
    }

    app.metrics.inc("qp_api_errors_total", { code: ErrorCode.INTERNAL_ERROR });
    request.log.error({ requestId, err: error }, "unhandled error");
    reply
      .status(500)
      .send(fail(requestId, ErrorCode.INTERNAL_ERROR, "Something went wrong. Please try again."));
  });

  app.setNotFoundHandler((request, reply) => {
    const requestId = request.requestId ?? "unknown";
    app.metrics.inc("qp_api_errors_total", { code: ErrorCode.NOT_FOUND });
    reply
      .status(404)
      .send(fail(requestId, ErrorCode.NOT_FOUND, "The requested resource was not found."));
  });
};

export default fp(errorHandlerPlugin, { name: "error-handler", dependencies: ["request-id"] });
