"use client";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=").slice(1).join("=")) : null;
}

export async function ensureCsrfToken(): Promise<string> {
  const existing = readCookie("__Host-ashiana_csrf");
  if (existing) return existing;
  const res = await fetch("/api/auth/csrf", { credentials: "same-origin" });
  const data = (await res.json()) as { csrfToken?: string };
  return data.csrfToken ?? "";
}

export async function apiFetch<T = unknown>(
  url: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);

  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = await ensureCsrfToken();
    if (csrf) headers.set("x-csrf-token", csrf);
  }

  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res = await fetch(url, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  // Seamless refresh token rotation on 401
  if (res.status === 401 && !url.startsWith("/api/auth/")) {
    const csrf = await ensureCsrfToken();
    const refreshRes = await fetch("/api/auth/refresh", {
      method: "POST",
      headers: csrf ? { "x-csrf-token": csrf } : {},
      credentials: "same-origin",
    });
    if (refreshRes.ok) {
      const nextCsrf = await ensureCsrfToken();
      if (nextCsrf) headers.set("x-csrf-token", nextCsrf);
      res = await fetch(url, {
        ...init,
        headers,
        credentials: "same-origin",
      });
    }
  }

  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}
