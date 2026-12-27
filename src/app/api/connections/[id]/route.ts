import { ownConnection } from "@/server/access";
import { body, description, route, str } from "@/server/http";
import { deleteConnection, details, renameConnection, updateConnection, updateSettings } from "@/server/repos/connections";
import { checkedInput, settingsOnly } from "@/server/save-connection";

export const GET = route(async (_req, p) => details(await ownConnection(p.id)));

export const PUT = route(async (req, p) => {
  const row = await ownConnection(p.id);
  const b = await body(req);
  const light = settingsOnly(b, row);
  if (light) return void updateSettings(row.id, light);
  updateConnection(row.id, await checkedInput(b, row.owner_id, row));
});
/** Name and description. Works even when the database is down. */
export const PATCH = route(async (req, p) => {
  const row = await ownConnection(p.id);
  const b = await body(req);
  renameConnection(row.id, str(b, "name", "Name", 100), description(b));
});
export const DELETE = route(async (_req, p) => {
  const row = await ownConnection(p.id);
  deleteConnection(row.id);
});
