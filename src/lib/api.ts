export class ApiError extends Error {
  constructor(message: string, public status: number, public extra: Record<string, unknown>) { super(message); }
}

export async function api<T = unknown>(url: string, method = "GET", data?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: data === undefined ? undefined : { "content-type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.", 0, {});
  }
  const json = await res.json().catch(() => ({ error: `Server error (${res.status}).` }));
  if (res.ok) return json as T;
  if (res.status === 401 && !url.startsWith("/api/auth/")) window.location.href = "/login";
  const { error, ...extra } = json;
  throw new ApiError(error ?? "Request failed.", res.status, extra);
}
export const fetcher = <T,>(url: string) => api<T>(url);
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const paths = {
  tables: (id: number, schema: string) => `/api/connections/${id}/tables?schema=${encodeURIComponent(schema)}`,
  schema: (id: number, schema: string, table: string) =>
    `/api/connections/${id}/tables/${encodeURIComponent(table)}/schema?schema=${encodeURIComponent(schema)}`,
  rows: (id: number, table: string) => `/api/connections/${id}/tables/${encodeURIComponent(table)}/rows`,
  edits: (id: number, table: string) => `/api/connections/${id}/tables/${encodeURIComponent(table)}/edits`,
};
export const formatCount = (rows: number | null, estimated = false) =>
  rows === null ? "–" : (estimated ? "~" : "") + rows.toLocaleString("en-US");
