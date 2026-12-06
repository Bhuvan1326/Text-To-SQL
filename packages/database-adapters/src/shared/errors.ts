export type AdapterErrorCode =
  | "connection_failed"
  | "authentication_failed"
  | "timeout"
  | "query_failed"
  | "invalid_query"
  | "introspection_failed"
  | "invalid_config"
  | "blocked_destination"
  | "not_connected";

export class AdapterError extends Error {
  readonly code: AdapterErrorCode;
  readonly driverCode: string | null;

  constructor(code: AdapterErrorCode, message: string, driverCode: string | null = null) {
    super(message);
    this.name = "AdapterError";
    this.code = code;
    this.driverCode = driverCode;
  }
}

export function driverErrorCode(err: unknown): string | null {
  if (err && typeof err === "object") {
    const e = err as { code?: unknown };
    if (typeof e.code === "string" && e.code.length <= 32) return e.code;
  }
  return null;
}
