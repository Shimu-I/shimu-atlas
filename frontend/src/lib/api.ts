import { clearCache } from "./cache";

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) {
    super(message);
  }
}

/** FastAPI sends validation errors as a list; turn them into one readable sentence. */
function messageFrom(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail.map((d) => {
      const field = Array.isArray(d?.loc) ? String(d.loc[d.loc.length - 1]) : "";
      return field ? `${field}: ${d?.msg ?? "invalid"}` : String(d?.msg ?? "invalid");
    });
    if (parts.length) return parts.join("; ");
  }
  return "Something went wrong";
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    credentials: "same-origin",
    ...rest,
    headers: json !== undefined ? { "content-type": "application/json", ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const changes = (rest.method ?? "GET").toUpperCase() !== "GET";
  if (res.status === 204) {          // "No content" is how every delete answers, so it must empty the cache too
    if (changes) clearCache();
    return undefined as T;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, messageFrom((data as { detail?: unknown }).detail), data as Record<string, unknown>);
  if (changes) clearCache();
  return data as T;
}
