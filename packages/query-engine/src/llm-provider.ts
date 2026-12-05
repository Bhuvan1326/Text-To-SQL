import type { GenerationRequest, ProviderResponse } from "./types.js";

/**
 * Every LLM provider adapter implements this single method. No adapter
 * ever has execution capability — it returns a candidate query and
 * metadata only (docs/ARCHITECTURE.md §5: "generation and execution are
 * architecturally separate"). Callers MUST still run the result through
 * the sql-engine validator before treating it as safe.
 *
 * Real adapters (Anthropic, OpenAI-compatible, Ollama) are implemented as
 * separate modules that also satisfy this interface; none of them are
 * hard-coded into query-generator.ts, so swapping providers is a config
 * change, not a code change (product spec §7).
 */
export interface LLMProvider {
  readonly name: string;
  generate(request: GenerationRequest): Promise<ProviderResponse>;
}

/**
 * Thrown when a real provider adapter is selected but cannot actually run
 * (missing API key, invalid base URL, etc). Distinct from
 * ProviderResponseError (which means the provider ran but returned
 * something unparseable) — callers map this to the `PROVIDER_UNAVAILABLE`
 * or a configuration-specific error, and it must NEVER be silently
 * swallowed into a fallback to MockLLMProvider.
 */
export class ProviderConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigurationError";
  }
}

/**
 * Thrown when a real provider's HTTP call fails (network error, non-2xx
 * response, timeout). Carries the HTTP status if one was received, so
 * callers can distinguish e.g. a 429 rate-limit from a 500.
 */
export class ProviderRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "ProviderRequestError";
  }
}
/**
 * Thrown when a provider's raw output cannot be parsed/repaired into a
 * valid ProviderResponse. Callers should surface this as a user-friendly
 * error (docs/API_CONTRACT.md `LLM_INVALID_RESPONSE`), never as a raw
 * parser exception.
 */
export class ProviderResponseError extends Error {
  constructor(
    message: string,
    readonly raw: unknown
  ) {
    super(message);
    this.name = "ProviderResponseError";
  }
}

/**
 * Validates that a parsed JSON value has the minimum required shape of a
 * ProviderResponse before it's trusted by the rest of the system. Real
 * adapters call this after parseProviderJson() — an LLM can return
 * syntactically valid JSON that's still missing required fields or has
 * the wrong types, and that must be treated the same as unparseable
 * output (LLM_INVALID_RESPONSE), never passed through with `as` casts.
 */
export function coerceProviderResponse(
  parsed: unknown,
  dialect: GenerationRequest["dialect"]
): ProviderResponse {
  if (typeof parsed !== "object" || parsed === null) {
    throw new ProviderResponseError("Model response was not a JSON object.", parsed);
  }
  const p = parsed as Record<string, unknown>;

  const status = p.status;
  if (status !== "success" && status !== "needs_clarification" && status !== "error") {
    throw new ProviderResponseError(
      "Model response had an invalid or missing 'status' field.",
      parsed
    );
  }

  const asStringArray = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const asNullableString = (v: unknown): string | null => (typeof v === "string" ? v : null);

  return {
    status,
    dialect,
    queryType:
      p.queryType === "SELECT" || p.queryType === "FIND" || p.queryType === "AGGREGATE"
        ? p.queryType
        : null,
    query: asNullableString(p.query),
    explanation: asNullableString(p.explanation),
    tablesUsed: asStringArray(p.tablesUsed),
    columnsUsed: asStringArray(p.columnsUsed),
    assumptions: asStringArray(p.assumptions),
    needsClarification:
      typeof p.needsClarification === "boolean"
        ? p.needsClarification
        : status === "needs_clarification",
    clarificationQuestion: asNullableString(p.clarificationQuestion),
    confidence: typeof p.confidence === "number" ? p.confidence : null,
    warnings: asStringArray(p.warnings),
    ir: null
  };
}

/**
 * Attempts to parse a provider's raw text output as the structured JSON
 * response. Real adapters call this after receiving text from the LLM API;
 * it is the "one safe repair attempt" from the product spec §7 — if the
 * first parse fails, it retries after stripping common wrapping (markdown
 * code fences, leading/trailing prose) before giving up.
 */
export function parseProviderJson(rawText: string): unknown {
  try {
    return JSON.parse(rawText);
  } catch {
    // Repair attempt: strip markdown code fences and retry once.
    const stripped = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();
    try {
      return JSON.parse(stripped);
    } catch {
      throw new ProviderResponseError(
        "Model response was not valid JSON, even after repair.",
        rawText
      );
    }
  }
}
