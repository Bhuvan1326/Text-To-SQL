import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { __resetEnvCacheForTests } from "./env.js";
import { buildServer } from "./server.js";

describe("API transport hardening", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    __resetEnvCacheForTests();
    process.env.LLM_PROVIDER = "mock";
    process.env.API_BODY_LIMIT_BYTES = "65536";
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.LLM_PROVIDER;
    delete process.env.API_BODY_LIMIT_BYTES;
    __resetEnvCacheForTests();
  });

  it("rejects oversized JSON bodies with 413", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/sessions",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ locale: "en", pad: "x".repeat(200_000) })
    });
    expect(res.statusCode).toBe(413);
  });

  it("rejects malformed JSON with 400, not 500", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/sessions",
      headers: { "content-type": "application/json" },
      payload: '{"locale": "en", broken'
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects deeply nested JSON without crashing", async () => {
    const depth = 5000;
    const res = await app.inject({
      method: "POST",
      url: "/api/sessions",
      headers: { "content-type": "application/json" },
      payload: `${"[".repeat(depth)}${"]".repeat(depth)}`
    });
    expect([400, 413, 500]).toContain(res.statusCode);
    expect(res.statusCode).not.toBe(200);
  });

  it("rejects requests with an invalid content-type for JSON routes", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/sessions",
      headers: { "content-type": "text/plain" },
      payload: '{"locale":"en"}'
    });
    expect([400, 415]).toContain(res.statusCode);
  });

  it("does not reflect the session signing secret or auth headers in error bodies", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer super-secret-token-value"
      },
      payload: { sessionId: "not-a-uuid", question: "hi" }
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.body).not.toContain("super-secret-token-value");
    expect(res.body).not.toContain("SESSION_SIGNING_SECRET");
  });
});
