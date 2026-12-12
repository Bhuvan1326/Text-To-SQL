import { ApiError, type ApiErrorBody } from "./types.js";

const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000/api";

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  formData?: FormData;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, formData } = options;

  const init: RequestInit = {
    method,
    credentials: "include"
  };

  if (formData) {
    init.body = formData;
  } else if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch {
    throw new ApiError({
      status: "error",
      requestId: "network",
      error: {
        code: "NETWORK_ERROR",
        message: "Could not reach the Text-To-SQL server. Check your connection and try again.",
        details: null
      }
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ApiError({
      status: "error",
      requestId: "parse",
      error: {
        code: "INTERNAL_ERROR",
        message: "The server returned an unreadable response.",
        details: null
      }
    });
  }

  if (!response.ok || (json as { status?: string }).status === "error") {
    throw new ApiError(json as ApiErrorBody);
  }

  return (json as { data: T }).data;
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: <T>(path: string, formData: FormData) => request<T>(path, { method: "POST", formData })
};

export { ApiError };
