import { ProviderRequestError } from "../llm-provider.js";

export type FetchLike = typeof fetch;

export interface HttpCallOptions {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  maxRetries?: number;
  fetchImpl?: FetchLike;
}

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
