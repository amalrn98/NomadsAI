export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000").replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

let warmUp: Promise<void> | null = null;

/**
 * Free Render instances sleep when idle. A cheap liveness request on page load
 * starts the wake-up while the traveler is still typing. It never calls Gemini.
 */
export function warmBackend(): Promise<void> {
  if (!warmUp) {
    warmUp = fetch(`${API_BASE}/healthz`, { method: "GET", cache: "no-store" })
      .then(() => undefined)
      .catch(() => {
        warmUp = null;
      });
  }
  return warmUp;
}

function detailMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (Array.isArray(detail) && detail[0] && typeof detail[0] === "object" && "msg" in detail[0]) {
      return String((detail[0] as { msg: unknown }).msg).replace(/^Value error, /, "");
    }
  }
  return fallback;
}

export function friendlyStatus(status: number): string {
  if (status === 429) return "Too many requests in a short time. Wait a minute, then try again.";
  if (status === 401) return "Your session has expired. Sign in again.";
  if (status >= 500) return "The planning service could not finish this request. Try again in a moment.";
  return "The request could not be completed.";
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 30000);
  options.signal?.addEventListener("abort", () => controller.abort());
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(
      controller.signal.aborted
        ? "The server took too long to respond. It may be waking up; try again."
        : "Could not reach the NomadsAI server. Check your connection and try again.",
      0,
    );
  } finally {
    window.clearTimeout(timeout);
  }

  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const fallback = friendlyStatus(response.status);
    // 422 carries user-facing validation or clarification text from the API.
    const message = response.status === 422 || response.status === 400 ? detailMessage(body, fallback) : fallback;
    throw new ApiError(message, response.status);
  }
  return body as T;
}
