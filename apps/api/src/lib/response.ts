/**
 * Success/error envelope shapes. Kept in sync with docs/API_CONTRACT.md §0.
 * Error responses NEVER include stack traces, internal paths, credentials,
 * or raw upstream provider error bodies (see docs/THREAT_MODEL.md T10).
 */

export interface SuccessEnvelope<T> {
  status: "success";
  requestId: string;
  data: T;
}

export interface ErrorEnvelope {
  status: "error";
  requestId: string;
  error: {
    code: string;
    message: string;
    details: unknown;
  };
}

export function ok<T>(requestId: string, data: T): SuccessEnvelope<T> {
  return { status: "success", requestId, data };
}

export function fail(
  requestId: string,
  code: string,
  message: string,
  details: unknown = null
): ErrorEnvelope {
  return { status: "error", requestId, error: { code, message, details } };
}
