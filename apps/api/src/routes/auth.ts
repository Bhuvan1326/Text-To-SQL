import { randomUUID } from "node:crypto";

import { credentialsSchema } from "@querypilot/shared";
import type {
  FastifyInstance,
  FastifyPluginAsync,
  FastifyReply,
  RouteShorthandOptions
} from "fastify";

import { clearAuthCookie, getAuthUser, setAuthCookie } from "../lib/auth.js";
import { AppError, ErrorCode } from "../lib/errors.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { ok } from "../lib/response.js";
import type { UserRecord } from "../store/metadata-store.js";

const authRateLimit = (app: FastifyInstance): RouteShorthandOptions => ({
  config: {
    rateLimit: {
      max: app.config.AUTH_RATE_LIMIT_PER_MINUTE,
      timeWindow: "1 minute",
      hook: "preHandler"
    }
  }
});

function toUserView(user: UserRecord) {
  return {
    userId: user.userId,
    email: user.email,
    createdAt: user.createdAt
  };
}

const authRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/auth/register", authRateLimit(app), async (request, reply: FastifyReply) => {
    const parsed = credentialsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "A valid email and a password of at least 8 characters are required.",
        parsed.error.flatten()
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    if (await app.store.getUserByEmail(email)) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "An account with this email already exists.");
    }

    const user: UserRecord = {
      userId: randomUUID(),
      email,
      passwordHash: await hashPassword(parsed.data.password),
      createdAt: new Date().toISOString()
    };
    await app.store.createUser(user);

    setAuthCookie(app, reply, user.userId);
    app.log.info({ userId: user.userId }, "user registered");
    reply.status(201).send(ok(request.requestId, toUserView(user)));
  });

  app.post("/api/auth/login", authRateLimit(app), async (request, reply: FastifyReply) => {
    const parsed = credentialsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "A valid email and password are required.",
        parsed.error.flatten()
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await app.store.getUserByEmail(email);
    const valid = user !== null && (await verifyPassword(parsed.data.password, user.passwordHash));
    if (!user || !valid) {
      // Generic message — do not reveal whether the email exists.
      throw new AppError(ErrorCode.UNAUTHORIZED, "Invalid email or password.");
    }

    setAuthCookie(app, reply, user.userId);
    reply.send(ok(request.requestId, toUserView(user)));
  });

  app.post("/api/auth/logout", async (request, reply: FastifyReply) => {
    clearAuthCookie(app, reply);
    reply.send(ok(request.requestId, { loggedOut: true }));
  });

  app.get("/api/auth/me", async (request, reply: FastifyReply) => {
    const user = await getAuthUser(app, request);
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required.");
    }
    reply.send(ok(request.requestId, toUserView(user)));
  });
};

export default authRoutes;
