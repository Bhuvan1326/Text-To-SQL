import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildServer } from "../server.js";

/**
 * Regression test for a real bug found during the Phase 3 audit:
 * `expiresAt`/`retentionDeadline` was computed and shown to the user but
 * never actually checked by any route, so a session never expired in
 * practice. Fixed via the centralized `requireActiveSession` guard in
 * lib/session-guard.ts, used by every route that accepts a sessionId.
 */
describe("Session expiry enforcement", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    // A near-zero TTL lets the test observe real expiry without waiting.
    process.env.SESSION_TTL_HOURS = "0.0000001"; // ~0.36ms
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.SESSION_TTL_HOURS;
  });

  it("rejects access to a session once its retention deadline has passed", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    expect(createRes.statusCode).toBe(201);
    const sessionId = createRes.json().data.sessionId as string;

    // Give the near-zero TTL time to elapse.
    await new Promise((resolve) => setTimeout(resolve, 20));

    const getRes = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(getRes.statusCode).toBe(401);
    expect(getRes.json().error.code).toBe("SESSION_EXPIRED");
  });

  it("rejects schema operations against an expired session", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    const sessionId = createRes.json().data.sessionId as string;

    await new Promise((resolve) => setTimeout(resolve, 20));

    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: { type: "ddl_text", content: "CREATE TABLE t (id INTEGER PRIMARY KEY);" }
      }
    });
    expect(schemaRes.statusCode).toBe(401);
    expect(schemaRes.json().error.code).toBe("SESSION_EXPIRED");
  });
});
