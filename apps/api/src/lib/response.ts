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
