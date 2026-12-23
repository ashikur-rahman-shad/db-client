import { dbCall, openConnection, schemaOf } from "@/server/access";
import { HttpError } from "@/server/errors";
import { body, route } from "@/server/http";
import { tableSchema } from "@/server/metadata";
import { readEdits } from "@/server/validate";

export const POST = route(async (req, p) => {
  const o = await openConnection(p.id);
  const b = await body(req);
  const schema = schemaOf(o, String(b.schema));
  const edits = readEdits(b.edits);
  const { write, update } = o.summary.access;
  if (!update && edits.some((e) => e.type === "update")) throw new HttpError(403, "You do not have update permission on this connection.");
  if (!write && edits.some((e) => e.type !== "update")) throw new HttpError(403, "You do not have write permission on this connection.");
  // Always use the current structure here: a stale key could match the wrong rows.
  const { data: meta } = await tableSchema(o, schema, p.table, true);
  if (meta.editBlocked && (meta.kind === "view" || edits.some((e) => e.type !== "insert"))) throw new HttpError(422, meta.editBlocked);
  await dbCall(() => o.driver.applyEdits(schema, p.table, meta, edits));
});
