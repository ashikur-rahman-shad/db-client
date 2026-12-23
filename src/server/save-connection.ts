import type { ConnectionInput } from "@/lib/types";
import { DB_TYPES } from "@/lib/db-types";
import { dbCall, readParams } from "./access";
import { createDriver } from "./drivers";
import { HttpError } from "./errors";
import { str } from "./http";

/** Connects with the given details and lists the schemas the account can use. */
export async function testConnection(b: Record<string, unknown>, storedPassword?: string) {
  const driver = createDriver(readParams(b, storedPassword));
  try {
    return await dbCall(() => driver.listSchemas());
  } finally {
    void driver.close().catch(() => {});
  }
}

/** Validates the form and checks again that every chosen schema is reachable. */
export async function checkedInput(b: Record<string, unknown>, storedPassword?: string): Promise<ConnectionInput> {
  const params = readParams(b, storedPassword);
  const name = str(b, "name", "Name", 100);
  const word = DB_TYPES[params.type].schemaWord;
  const schemas = Array.isArray(b.schemas) ? [...new Set(b.schemas.filter((s): s is string => typeof s === "string"))] : [];
  if (!schemas.length) throw new HttpError(400, `Select at least one of the ${word}.`);
  const usable = new Set((await testConnection(b, storedPassword)).map((s) => s.name));
  const denied = schemas.filter((s) => !usable.has(s));
  if (denied.length) throw new HttpError(422, `This account cannot access: ${denied.join(", ")}.`, { denied });
  return { ...params, name, schemas, cacheEnabled: b.cacheEnabled !== false };
}
