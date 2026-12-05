import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";

import { loadEnv } from "./env.js";
import { reapExpiredSessions } from "./lib/session-reaper.js";
import configPlugin from "./plugins/config.js";
import errorHandlerPlugin from "./plugins/error-handler.js";
import postgresPlugin from "./plugins/postgres.js";
import requestIdPlugin from "./plugins/request-id.js";
import servicesPlugin from "./plugins/services.js";
import storePlugin from "./plugins/store.js";
import healthRoutes from "./routes/health.js";
import historyRoutes from "./routes/history.js";
import queryRoutes from "./routes/query.js";
import schemaRoutes from "./routes/schema.js";
import sessionRoutes from "./routes/sessions.js";
import settingsRoutes from "./routes/settings.js";

// history, settings, and auth routes remain deferred — see docs/TODO.md.

export async function buildServer() {
  const env = loadEnv();

  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      // Redact anything that could ever carry a secret or session token,
      // even if a future log call accidentally includes one of these keys.
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "*.password",
          "*.apiKey",
          "*.api_key",
          "*.token",
          "*.secret",
          "*.connectionString",
          "*.DATABASE_URL",
          "*.SESSION_SIGNING_SECRET"
        ],
        censor: "[redacted]"
      }
    },
    trustProxy: true
  });

  await app.register(requestIdPlugin);
  await app.register(configPlugin);
  await app.register(errorHandlerPlugin);

  await app.register(cors, {
    origin: env.CORS_ALLOWED_ORIGINS,
    credentials: true
  });

  await app.register(cookie, {
    secret: env.SESSION_SIGNING_SECRET
  });

  await app.register(multipart, {
    limits: {
      fileSize: env.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024,
      files: 1
    }
  });

  await app.register(rateLimit, {
    global: false // per-route limits are configured where each route is registered
  });

  await app.register(postgresPlugin);
  await app.register(storePlugin);
  await app.register(servicesPlugin);

  await app.register(healthRoutes);
  await app.register(sessionRoutes);
  await app.register(schemaRoutes);
  await app.register(queryRoutes);
  await app.register(historyRoutes);
  await app.register(settingsRoutes);

  // Retention enforcement: sweep on startup (cleans workspaces orphaned by a
  // previous process) and then every minute. unref() so the timer never
  // keeps the process alive; cleared on close so tests don't leak timers.
  const runReaper = () => {
    reapExpiredSessions(app).catch((err: unknown) => {
      app.log.error({ err }, "session reaper failed");
    });
  };
  runReaper();
  const reaperTimer = setInterval(runReaper, 60_000);
  reaperTimer.unref();
  app.addHook("onClose", async () => {
    clearInterval(reaperTimer);
  });

  return app;
}

async function main() {
  const app = await buildServer();
  const env = loadEnv();
  try {
    await app.listen({ port: env.API_PORT, host: env.API_HOST });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "shutting down");
    await app.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

// Only auto-start when run directly (not when imported by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
