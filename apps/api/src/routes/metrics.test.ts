import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildServer } from "../server.js";

describe("GET /api/metrics", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves Prometheus text exposition with expected series", async () => {
    await app.inject({ method: "GET", url: "/health" });
    const response = await app.inject({ method: "GET", url: "/api/metrics" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/plain");
    const body = response.body;
    expect(body).toContain("# TYPE qp_http_requests_total counter");
    expect(body).toContain("# TYPE qp_http_request_duration_seconds histogram");
    expect(body).toContain("qp_process_resident_memory_bytes");
    expect(body).toContain("qp_nodejs_uptime_seconds");
    expect(body).toContain("qp_db_connections_active");
    expect(body).toContain("qp_db_connections_limit");
  });

  it("counts requests by route pattern, method, and status class", async () => {
    await app.inject({ method: "GET", url: "/health" });
    await app.inject({ method: "GET", url: "/health" });
    await app.inject({ method: "GET", url: "/does-not-exist" });

    const body = (await app.inject({ method: "GET", url: "/api/metrics" })).body;
    expect(body).toMatch(
      /qp_http_requests_total\{method="GET",route="\/health",status_class="2xx"\} [2-9]/
    );
    expect(body).toMatch(
      /qp_http_requests_total\{method="GET",route="unmatched",status_class="4xx"\} [1-9]/
    );
  });

  it("records error counters by AppError code", async () => {
    // 404 exercises the NOT_FOUND AppError path in the error handler.
    await app.inject({ method: "GET", url: "/missing-route" });

    const body = (await app.inject({ method: "GET", url: "/api/metrics" })).body;
    expect(body).toMatch(/qp_api_errors_total\{code="NOT_FOUND"\} [1-9]/);
  });

  it("does not leak session IDs, emails, or query text into labels", async () => {
    const sessionRes = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    const sessionId = sessionRes.json().data.sessionId as string;

    const body = (await app.inject({ method: "GET", url: "/api/metrics" })).body;
    expect(body).not.toContain(sessionId);
    expect(body).not.toContain("@");
    expect(body).not.toContain("SELECT");
  });
});
