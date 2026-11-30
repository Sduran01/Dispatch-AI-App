// Minimal fetch wrapper for the FastAPI backend.
//
// - Relative URLs: /api/* is served from this origin and forwarded to FastAPI
//   (next.config.ts), so the browser sends the httpOnly auth cookies itself.
// - Errors become ApiError with the backend's {error: {code, message, details}}.
// - On 401 the session is refreshed once and the request retried. Concurrent
//   401s share one refresh: the backend treats a reused refresh token as theft
//   and revokes every session, so parallel refreshes would log the user out.

export type ValidationDetail = { loc: (string | number)[]; msg: string; type: string };

export class ApiError extends Error {
  /**
   * True when the user must log in again: a 401 that a session refresh could not
   * fix, or an account that was deactivated while signed in.
   */
  sessionEnded = false;

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ValidationDetail[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

// Endpoints that must not trigger a refresh: they establish or end a session.
const NO_REFRESH = new Set([
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/refresh",
  "/api/auth/logout",
]);

// Per-request account checks (see backend services/auth.py) that end the session.
const SIGN_IN_BLOCKED = new Set(["account_inactive", "account_pending"]);

let refreshInFlight: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshInFlight ??= fetch("/api/auth/refresh", { method: "POST" })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
};

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const { error } = await response.json();
    return new ApiError(response.status, error.code, error.message, error.details ?? []);
  } catch {
    return new ApiError(response.status, "http_error", response.statusText || "Request failed.");
  }
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query } = options;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      params.append(key, item);
    }
  }
  const url = params.size ? `${path}?${params}` : path;
  const init: RequestInit = {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  };

  const canRefresh = !NO_REFRESH.has(path);
  let response = await fetch(url, init);
  if (response.status === 401 && canRefresh && (await refreshSession())) {
    response = await fetch(url, init);
  }
  if (!response.ok) {
    const error = await toApiError(response);
    error.sessionEnded =
      canRefresh && (response.status === 401 || SIGN_IN_BLOCKED.has(error.code));
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
