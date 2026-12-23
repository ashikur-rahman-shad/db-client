import type { NextRequest } from "next/server";
import type { ConnectionParams, ConnectionSummary, DbType } from "@/lib/types";
import { DB_TYPES } from "@/lib/db-types";
import { requireUser } from "./auth";
import { getDriver } from "./drivers";
import type { DbDriver } from "./drivers/types";
import { HttpError } from "./errors";
import { id, str } from "./http";
import { accessible, findConnection, rowParams, type ConnectionRow } from "./repos/connections";

export interface Opened { userId: number; summary: ConnectionSummary; row: ConnectionRow; driver: DbDriver }

export async function openConnection(rawId: string): Promise<Opened> {
  const user = await requireUser();
  const cid = id(rawId);
  const [summary] = accessible(user.id, cid);
  const row = summary && findConnection(cid);
  if (!row) throw new HttpError(404, "This connection does not exist or is no longer shared with you.");
  return { userId: user.id, summary, row, driver: getDriver(cid, row.version, () => rowParams(row)) };
}

export async function ownConnection(rawId: string): Promise<ConnectionRow> {
  const user = await requireUser();
  const row = findConnection(id(rawId));
  if (!row || row.owner_id !== user.id) throw new HttpError(404, "Connection not found, or you are not its owner.");
  return row;
}

/** The schema must be one the owner selected. */
export function schemaOf(o: Opened, req: NextRequest | string): string {
  const s = typeof req === "string" ? req : req.nextUrl.searchParams.get("schema") ?? "";
  if (!o.summary.schemas.includes(s)) throw new HttpError(403, "This schema is not part of the connection.");
  return s;
}

/** Runs a driver call and turns database errors into readable 422 responses. */
export async function dbCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(422, dbMessage(e), { index: (e as { index?: number }).index });
  }
}
export function dbMessage(e: unknown): string {
  const err = e as Error & { code?: string; errors?: Error[]; address?: string; port?: number };
  const inner = err.errors?.[0] as typeof err | undefined;
  const code = err.code ?? inner?.code;
  if (code === "ECONNREFUSED") return "Nothing is listening at this host and port.";
  if (code === "ENOTFOUND") return "Host not found.";
  if (code === "ETIMEDOUT" || /connection timeout|timeout expired/i.test(err.message)) return "The database did not answer in time. Check host, port and firewall.";
  if (code === "PROTOCOL_SEQUENCE_TIMEOUT") return "The statement took too long and was stopped.";
  if (/allowPublicKeyRetrieval/.test(err.message)) return "This MySQL account only accepts a password over an encrypted connection. Set SSL to On and test again.";
  if (/does not support secure connection|does not support SSL/i.test(err.message)) return "This server does not support SSL. Set SSL to Off and test again.";
  return err.message || inner?.message || "Unknown database error.";
}

export function readParams(b: Record<string, unknown>, storedPassword?: string): ConnectionParams {
  const type = b.type as DbType;
  if (!Object.hasOwn(DB_TYPES, type)) throw new HttpError(400, "Choose a database type.");
  const info = DB_TYPES[type];
  const port = Number(b.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new HttpError(400, "Port must be between 1 and 65535.");
  // Empty means "keep the saved one" when editing. Some accounts really have no password.
  const password = typeof b.password === "string" && b.password !== "" ? b.password : storedPassword ?? "";
  return {
    type, port, password, host: str(b, "host", "Host"), username: str(b, "username", "User"),
    database: info.databaseRequired ? str(b, "database", b.oracleMode === "sid" ? "SID" : info.databaseLabel) : String(b.database ?? "").trim(),
    oracleMode: b.oracleMode === "sid" ? "sid" : "service",
    ssl: b.ssl === "on" || b.ssl === "verify" ? b.ssl : "off",
  };
}
