/**
 * Simple in-memory sliding-window rate limiter, keyed by an arbitrary
 * string (session ID, IP address, etc.). Suitable for a single-instance
 * deployment; documented limitation: a multi-instance deployment needs a
 * shared store (e.g. Redis) — tracked as a follow-up in docs/TODO.md.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number
  ) {}

  /** Records a hit for `key` and returns whether it is allowed under the limit. */
  check(key: string, now: number = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const windowStart = now - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((ts) => ts > windowStart);

    if (recent.length >= this.limit) {
      const retryAfterMs = recent[0]! + this.windowMs - now;
      this.hits.set(key, recent);
      return { allowed: false, retryAfterMs: Math.max(retryAfterMs, 0) };
    }

    recent.push(now);
    this.hits.set(key, recent);
    return { allowed: true, retryAfterMs: 0 };
  }

  /** Clears all tracked state — used in tests and on graceful shutdown. */
  reset(): void {
    this.hits.clear();
  }
}
