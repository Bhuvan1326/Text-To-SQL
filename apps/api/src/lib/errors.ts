/**
 * Stable machine-readable error codes. See docs/API_CONTRACT.md §9 for the
 * authoritative table (HTTP status per code). Extend this enum, never
 * invent ad-hoc string codes at call sites.
 */
export const ErrorCode = {
  SCHEMA_NOT_FOUND: "SCHEMA_NOT_FOUND",
  EMPTY_QUESTION: "EMPTY_QUESTION",
  UNSUPPORTED_DIALECT: "UNSUPPORTED_DIALECT",
  INVALID_FILE: "INVALID_FILE",
  CORRUPT_DATABASE: "CORRUPT_DATABASE",
  UNKNOWN_IDENTIFIER: "UNKNOWN_IDENTIFIER",
  LLM_INVALID_RESPONSE: "LLM_INVALID_RESPONSE",
  UNSAFE_QUERY: "UNSAFE_QUERY",
  EXECUTION_NOT_ALLOWED: "EXECUTION_NOT_ALLOWED",
  DB_CONNECTION_FAILED: "DB_CONNECTION_FAILED",
  QUERY_TIMEOUT: "QUERY_TIMEOUT",
  RESULT_TOO_LARGE: "RESULT_TOO_LARGE",
  RATE_LIMITED: "RATE_LIMITED",
  PROVIDER_UNAVAILABLE: "PROVIDER_UNAVAILABLE",
  CLOUD_AI_DISABLED: "CLOUD_AI_DISABLED",
  HISTORY_DISABLED: "HISTORY_DISABLED",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  NOT_FOUND: "NOT_FOUND",
  INTERNAL_ERROR: "INTERNAL_ERROR"
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

const STATUS_BY_CODE: Record<ErrorCodeValue, number> = {
  SCHEMA_NOT_FOUND: 404,
  EMPTY_QUESTION: 400,
  UNSUPPORTED_DIALECT: 400,
  INVALID_FILE: 400,
  CORRUPT_DATABASE: 422,
  UNKNOWN_IDENTIFIER: 422,
  LLM_INVALID_RESPONSE: 502,
  UNSAFE_QUERY: 422,
  EXECUTION_NOT_ALLOWED: 403,
  DB_CONNECTION_FAILED: 502,
  QUERY_TIMEOUT: 504,
  RESULT_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  PROVIDER_UNAVAILABLE: 502,
  CLOUD_AI_DISABLED: 409,
  HISTORY_DISABLED: 403,
  SESSION_EXPIRED: 401,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  INTERNAL_ERROR: 500
};

/** Thrown by route handlers/services; caught centrally by the error handler plugin. */
export class AppError extends Error {
  readonly code: ErrorCodeValue;
  readonly statusCode: number;
  readonly details: unknown;

  constructor(code: ErrorCodeValue, message: string, details: unknown = null) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = STATUS_BY_CODE[code];
    this.details = details;
  }
}
