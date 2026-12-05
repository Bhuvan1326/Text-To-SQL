import type { FastifyRequest } from "fastify";

/**
 * Keys rate-limit buckets by sessionId when the request body carries one,
 * falling back to IP otherwise. IP-only keying (the plugin default) is a
 * poor fit for QueryPilot: every other privacy/security boundary in this
 * app is session-scoped (docs/THREAT_MODEL.md), and many independent
 * users can legitimately share an IP (NAT, corporate proxy, or this
 * project's own test suite, where dozens of unrelated sessions were
 * indistinguishable from one abusive client).
 *
 * Requires `hook: "preHandler"` in the route's rateLimit config so the
 * JSON body has already been parsed when this runs.
 */
export function sessionAwareRateLimitKey(request: FastifyRequest): string {
  const body = request.body as { sessionId?: unknown } | undefined;
  if (body && typeof body.sessionId === "string" && body.sessionId.length > 0) {
    return `session:${body.sessionId}`;
  }
  return `ip:${request.ip}`;
}
