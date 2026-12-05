import { ProviderRequestError } from "../llm-provider.js";

export type FetchLike = typeof fetch;

export interface HttpCallOptions {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  /** Number of retries after the first attempt, only for 429 and 5xx responses. */
  maxRetries?: number;
  fetchImpl?: FetchLike;
}

/**
 * Shared request logic for all real LLM provider adapters: enforces a
 * timeout (a hung provider must never hang query generation forever),
 * retries a bounded number of times on 429 (rate limit) and 5xx
 * (transient server error) responses with a short backoff, and never
 * retries on 4xx client errors (bad request, auth failure) since retrying
 * those can't succeed and would just waste time/quota.
 *
 * `fetchImpl` is injectable so adapter tests can point at a local HTTP
 * double instead of a real provider endpoint — this is what makes the
 * retry/timeout/error-mapping logic itself verifiable without live
 * credentials or network access to the real provider.
 */
export async function callProviderHttp(
  options: HttpCallOptions
): Promise<{ status: number; body: string }> {
  const { url, method, headers, body, timeoutMs, maxRetries = 2 } = options;
  const fetchImpl = options.fetchImpl ?? fetch;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs)
      });

      const text = await response.text();

      if (response.ok) {
        return { status: response.status, body: text };
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === maxRetries) {
        throw new ProviderRequestError(
          `Provider request failed with status ${response.status}: ${truncate(text)}`,
          response.status
        );
      }
      lastError = new ProviderRequestError(
        `Provider request failed with status ${response.status}`,
        response.status
      );
      await sleep(backoffMs(attempt));
    } catch (err) {
      if (err instanceof ProviderRequestError) throw err;
      lastError = err;
      if (attempt === maxRetries) {
        const timedOut = err instanceof Error && err.name === "TimeoutError";
        throw new ProviderRequestError(
          timedOut
            ? `Provider request timed out after ${timeoutMs}ms.`
            : `Provider request failed: ${String(err instanceof Error ? err.message : err)}`
        );
      }
      await sleep(backoffMs(attempt));
    }
  }

  // Unreachable in practice (the loop always returns or throws), but keeps
  // the function's return type honest for the type checker.
  throw lastError instanceof Error
    ? lastError
    : new ProviderRequestError("Provider request failed.");
}

function backoffMs(attempt: number): number {
  return 200 * 2 ** attempt;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function truncate(text: string, max = 500): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
