import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildServer } from "../server.js";

describe("GET /health", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("responds with 200 and a success envelope without touching any dependency", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe("success");
    expect(body.data.status).toBe("alive");
    expect(typeof body.requestId).toBe("string");
  });

  it("includes an x-request-id response header", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.headers["x-request-id"]).toBeTruthy();
  });
});
