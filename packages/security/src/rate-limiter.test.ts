import { describe, expect, it } from "vitest";

import { RateLimiter } from "./rate-limiter.js";

describe("RateLimiter", () => {
  it("allows requests up to the limit within the window", () => {
    const limiter = new RateLimiter(3, 1000);
    const t = 0;
    expect(limiter.check("a", t).allowed).toBe(true);
    expect(limiter.check("a", t + 10).allowed).toBe(true);
    expect(limiter.check("a", t + 20).allowed).toBe(true);
  });

  it("rejects the request that exceeds the limit", () => {
    const limiter = new RateLimiter(2, 1000);
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 10).allowed).toBe(true);
    const third = limiter.check("a", 20);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterMs).toBeGreaterThan(0);
  });

  it("tracks independent windows per key", () => {
    const limiter = new RateLimiter(1, 1000);
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("b", 0).allowed).toBe(true);
    expect(limiter.check("a", 10).allowed).toBe(false);
  });

  it("allows again once the window has fully elapsed", () => {
    const limiter = new RateLimiter(1, 1000);
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 500).allowed).toBe(false);
    expect(limiter.check("a", 1001).allowed).toBe(true);
  });
});
