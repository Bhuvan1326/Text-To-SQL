import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { __resetEnvCacheForTests } from "../../apps/api/src/env.js";
import { buildServer } from "../../apps/api/src/server.js";

/**
 * BUG-001: @fastify/rate-limit was registered but no route opted in, so
 * 15 rapid generate calls with a configured limit of 5 all returned 200.
 * BUG-002: once enforced, blocked calls returned 500 instead of 429.
 * BUG-003: IP-only keying conflated unrelated sessions.
 * Uses its own server with a low limit so the test is fast.
 */
describe("Rate limiting is actually enforced", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    __resetEnvCacheForTests();
    process.env.LLM_PROVIDER = "mock";
    process.env.RATE_LIMIT_GENERATE_PER_MINUTE = "3";
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.RATE_LIMIT_GENERATE_PER_MINUTE;
    __resetEnvCacheForTests();
  });

  async function setup() {
    const s = await app.inject({ method: "POST", url: "/api/sessions", payload: { locale: "en" } });
    const sessionId = s.json().data.sessionId as string;
    const sc = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content: "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT);"
        }
      }
    });
    const payload = {
      sessionId,
      schemaId: sc.json().data.schemaId as string,
      dialect: "sqlite",
      inputLanguage: "en",
      outputLanguage: "en",
      question: "Show all employees."
    };
    return payload;
  }

  it("returns 429 RATE_LIMITED (not 200, not 500) past the limit", async () => {
    const payload = await setup();
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push(
        (await app.inject({ method: "POST", url: "/api/query/generate", payload })).statusCode
      );
    }
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    const blocked = await app.inject({ method: "POST", url: "/api/query/generate", payload });
    expect(blocked.json().error.code).toBe("RATE_LIMITED");
    expect(blocked.json().error).not.toHaveProperty("stack");
  });

  it("keeps two sessions from the same IP in independent buckets", async () => {
    const a = await setup();
    for (let i = 0; i < 4; i++)
      await app.inject({ method: "POST", url: "/api/query/generate", payload: a });
    expect(
      (await app.inject({ method: "POST", url: "/api/query/generate", payload: a })).statusCode
    ).toBe(429);
    const b = await setup();
    expect(
      (await app.inject({ method: "POST", url: "/api/query/generate", payload: b })).statusCode
    ).toBe(200);
  });
});
