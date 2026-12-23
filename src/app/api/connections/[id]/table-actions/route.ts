import type { TableAction } from "@/lib/types";
import { dbCall, openConnection, schemaOf } from "@/server/access";
import { HttpError } from "@/server/errors";
import { body, route } from "@/server/http";
import { afterTableAction } from "@/server/metadata";

const names = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x !== ""))] : []);

/** Truncate, drop, or drop columns. */
export const POST = route(async (req, p) => {
  const o = await openConnection(p.id);
  const b = await body(req);
  const schema = schemaOf(o, String(b.schema));
  const action = b.action as TableAction;
  const tables = names(b.tables), columns = names(b.columns);
  if (!["truncate", "drop", "dropColumns"].includes(action) || !tables.length || (action === "dropColumns" && (!columns.length || tables.length > 1))) throw new HttpError(400, "Invalid request.");
  if (!o.summary.access.write || !o.summary.access.update) throw new HttpError(403, "You need write and update permission for this.");
  const results = await dbCall(() => o.driver.tableAction(schema, action, tables, columns));
  const done = results.filter((r) => !r.error).map((r) => r.table);
  // A failed column drop may still have removed some columns.
  afterTableAction(o, schema, action, action === "dropColumns" ? tables : done);
  return { done, failed: results.filter((r) => r.error) };
});
