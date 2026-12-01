/** Error shape returned by the API: { error: { code, message, details? } } */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type RequestOptions = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown };

/**
 * Calls the API on the same origin (Vite proxy in dev, Vercel rewrite in production).
 * Writes always send a JSON body because the server rejects non-JSON writes (CSRF defence).
 */
export async function api<T>(path: string, { method = "GET", body }: RequestOptions = {}): Promise<T> {
  const isWrite = method !== "GET";
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: isWrite ? { "Content-Type": "application/json" } : undefined,
    body: isWrite ? JSON.stringify(body ?? {}) : undefined,
  });

  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "http_error",
      err?.message ?? `The server responded with ${res.status}.`,
      err?.details,
    );
  }
  return data as T;
}

/** Retry server/proxy errors (e.g. the free API host waking up), never 4xx. */
export function shouldRetry(failureCount: number, error: Error): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 3;
}
