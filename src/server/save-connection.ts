import { isDeepStrictEqual } from "node:util";
import type { ConnectionInput } from "@/lib/types";
import { DB_TYPES } from "@/lib/db-types";
import { dbCall, readParams } from "./access";
import { tryLogin } from "./drivers";
import { HttpError } from "./errors";
import { description, str } from "./http";
import { rowParams, type ConnectionRow } from "./repos/connections";

/** Connects with the given details and lists the schemas the account can use. */
export function testConnection(b: Record<string, unknown>, userId: number, storedPassword?: string) {
  const params = readParams(b, storedPassword);
  return dbCall(() => tryLogin(params, userId, (d) => d.listSchemas()));
}

/** The new settings, if login details are unchanged and no schema was added. These need no connection test. */
export function settingsOnly(b: Record<string, unknown>, row: ConnectionRow) {
  const old: string[] = JSON.parse(row.schemas);
  const schemas = Array.isArray(b.schemas) ? [...new Set(b.schemas)] : [];
  if (!schemas.length || !schemas.every((s) => old.includes(s)) || !isDeepStrictEqual(readParams(b, row.password), rowParams(row))) return null;
  return { name: str(b, "name", "Name", 100), description: description(b) ?? row.description, schemas: schemas as string[], cacheEnabled: b.cacheEnabled !== false, hideSchema: b.hideSchema === true && schemas.length === 1 };
}

/** Validates the form and checks again that every chosen schema is reachable. */
export async function checkedInput(b: Record<string, unknown>, userId: number, saved?: ConnectionRow): Promise<ConnectionInput> {
  const params = readParams(b, saved?.password);
  const name = str(b, "name", "Name", 100), about = description(b) ?? saved?.description ?? "";
  const word = DB_TYPES[params.type].schemaWord;
  const schemas = Array.isArray(b.schemas) ? [...new Set(b.schemas.filter((s): s is string => typeof s === "string"))] : [];
  if (!schemas.length) throw new HttpError(400, `Select at least one of the ${word}.`);
  const usable = new Set((await testConnection(b, userId, saved?.password)).map((s) => s.name));
  const denied = schemas.filter((s) => !usable.has(s));
  if (denied.length) throw new HttpError(422, `This account cannot access: ${denied.join(", ")}.`, { denied });
  return { ...params, name, description: about, schemas, cacheEnabled: b.cacheEnabled !== false, hideSchema: b.hideSchema === true && schemas.length === 1 };
}
