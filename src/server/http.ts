import { NextResponse, type NextRequest } from "next/server";
import { MAX_DESCRIPTION } from "@/lib/types";
import { HttpError } from "./errors";

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler: JSON in, JSON out, errors to `{ error }`. */
export function route<P = Record<string, string>>(fn: (req: NextRequest, params: P) => Promise<unknown>) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      return NextResponse.json((await fn(req, await ctx.params)) ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "Something went wrong on the server." }, { status: 500 });
    }
  };
}

export async function body(req: NextRequest): Promise<Record<string, unknown>> {
  // Requiring JSON blocks cross-site form posts.
  if (!req.headers.get("content-type")?.includes("application/json")) throw new HttpError(415, "Expected JSON.");
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "Invalid request.");
  return b as Record<string, unknown>;
}

export function str(b: Record<string, unknown>, key: string, label: string, max = 200): string {
  const v = b[key];
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `${label} is required.`);
  if (v.length > max) throw new HttpError(400, `${label} is too long.`);
  return v.trim();
}

/** Optional free text. Undefined means the request did not mention it. */
export function description(b: Record<string, unknown>): string | undefined {
  const v = b.description;
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new HttpError(400, "Invalid description.");
  if (v.trim().length > MAX_DESCRIPTION) throw new HttpError(400, `Description is too long. The limit is ${MAX_DESCRIPTION} characters.`);
  return v.trim();
}

export function password(b: Record<string, unknown>): string {
  const v = b.password;
  if (typeof v !== "string" || v.length < 8) throw new HttpError(400, "Password needs at least 8 characters.");
  if (v.length > 200) throw new HttpError(400, "Password is too long.");
  return v;
}

export function id(v: unknown): number {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new HttpError(404, "Not found.");
  return n;
}
