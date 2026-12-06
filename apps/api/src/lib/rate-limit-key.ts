import type { FastifyRequest } from "fastify";

export function sessionAwareRateLimitKey(request: FastifyRequest): string {
  const body = request.body as { sessionId?: unknown } | undefined;
  if (body && typeof body.sessionId === "string" && body.sessionId.length > 0) {
    return `session:${body.sessionId}`;
  }
  return `ip:${request.ip}`;
}
