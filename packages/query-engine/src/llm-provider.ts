import type { GenerationRequest, ProviderResponse } from "./types.js";

export interface LLMProvider {
  readonly name: string;
  generate(request: GenerationRequest): Promise<ProviderResponse>;
}

export class ProviderConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigurationError";
  }
}

export class ProviderRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "ProviderRequestError";
  }
}
export class ProviderResponseError extends Error {
  constructor(
    message: string,
    readonly raw: unknown
  ) {
    super(message);
    this.name = "ProviderResponseError";
  }
}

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

export function parseProviderJson(rawText: string): unknown {
  try {
    return JSON.parse(rawText);
  } catch {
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
