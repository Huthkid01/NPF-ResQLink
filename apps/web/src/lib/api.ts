import type { SessionUser } from "./auth-store";
import { useAuthStore } from "./auth-store";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public details?: Array<{ path: string; message: string }>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let refreshTask: Promise<boolean> | null = null;

export function refreshAccessToken(): Promise<boolean> {
  if (!refreshTask) {
    refreshTask = fetch("/api/v1/auth/refresh", { method: "POST", credentials: "include" })
      .then(async (response) => {
        if (!response.ok) {
          useAuthStore.getState().clear();
          return false;
        }
        const body = (await response.json()) as { data: { accessToken: string; user: SessionUser } };
        useAuthStore.getState().setSession(body.data.accessToken, body.data.user);
        return true;
      })
      .catch(() => {
        useAuthStore.getState().clear();
        return false;
      })
      .finally(() => {
        refreshTask = null;
      });
  }
  return refreshTask;
}

async function send(path: string, init: RequestInit | undefined, retry: boolean): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const token = useAuthStore.getState().accessToken;
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(path, { ...init, headers, credentials: "include" });
  if (response.status === 401 && retry && !path.startsWith("/api/v1/auth/")) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return send(path, init, false);
  }
  return response;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function fail(response: Response, body: unknown): never {
  const error = (body as { error?: { message?: string; code?: string; details?: Array<{ path: string; message: string }> } } | null)?.error;
  throw new ApiError(error?.message ?? "The request failed.", response.status, error?.code, error?.details);
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init, true);
  const body = await readBody(response);
  if (!response.ok) fail(response, body);
  return body as T;
}

export async function apiText(path: string): Promise<string> {
  const response = await send(path, undefined, true);
  if (!response.ok) fail(response, await readBody(response));
  return response.text();
}
