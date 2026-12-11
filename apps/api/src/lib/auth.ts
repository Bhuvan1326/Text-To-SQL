import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import type { UserRecord } from "../store/metadata-store.js";

/**
 * Resolves the authenticated user from the signed auth cookie, or null when
 * the cookie is absent, unsigned/invalid, or references a deleted account.
 */
export async function getAuthUser(
  app: FastifyInstance,
  request: FastifyRequest
): Promise<UserRecord | null> {
  const raw = request.cookies[app.config.AUTH_COOKIE_NAME];
  if (!raw) return null;
  const unsigned = request.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;
  return app.store.getUserById(unsigned.value);
}

export function setAuthCookie(app: FastifyInstance, reply: FastifyReply, userId: string): void {
  reply.setCookie(app.config.AUTH_COOKIE_NAME, userId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: app.config.NODE_ENV === "production",
    signed: true,
    maxAge: app.config.SESSION_TTL_HOURS * 3600
  });
}

export function clearAuthCookie(app: FastifyInstance, reply: FastifyReply): void {
  reply.clearCookie(app.config.AUTH_COOKIE_NAME, { path: "/" });
}
