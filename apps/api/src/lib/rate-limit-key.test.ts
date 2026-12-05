import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";

import { sessionAwareRateLimitKey } from "./rate-limit-key.js";

function fakeRequest(body: unknown, ip = "127.0.0.1"): FastifyRequest {
  return { body, ip } as unknown as FastifyRequest;
}

describe("sessionAwareRateLimitKey (BUG-003 regression)", () => {
  it("keys by sessionId when the body has one", () => {
    expect(sessionAwareRateLimitKey(fakeRequest({ sessionId: "abc-123" }))).toBe("session:abc-123");
  });
  it("falls back to IP when there is no sessionId", () => {
    expect(sessionAwareRateLimitKey(fakeRequest({ question: "hi" }, "10.0.0.5"))).toBe(
      "ip:10.0.0.5"
    );
  });
  it("falls back to IP when the body is missing", () => {
    expect(sessionAwareRateLimitKey(fakeRequest(undefined, "10.0.0.5"))).toBe("ip:10.0.0.5");
  });
  it("falls back to IP when sessionId is not a string", () => {
    expect(sessionAwareRateLimitKey(fakeRequest({ sessionId: 12345 }, "10.0.0.5"))).toBe(
      "ip:10.0.0.5"
    );
  });
  it("gives two sessions from the same IP different keys", () => {
    const a = sessionAwareRateLimitKey(fakeRequest({ sessionId: "a" }, "10.0.0.5"));
    const b = sessionAwareRateLimitKey(fakeRequest({ sessionId: "b" }, "10.0.0.5"));
    expect(a).not.toBe(b);
  });
});
