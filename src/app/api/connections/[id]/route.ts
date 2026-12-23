import { ownConnection } from "@/server/access";
import { dropDriver } from "@/server/drivers";
import { body, route } from "@/server/http";
import { deleteConnection, details, updateConnection } from "@/server/repos/connections";
import { checkedInput } from "@/server/save-connection";

export const GET = route(async (_req, p) => details(await ownConnection(p.id)));

export const PUT = route(async (req, p) => {
  const row = await ownConnection(p.id);
  updateConnection(row.id, await checkedInput(await body(req), row.password));
  dropDriver(row.id);
});
export const DELETE = route(async (_req, p) => {
  const row = await ownConnection(p.id);
  deleteConnection(row.id);
  dropDriver(row.id);
});
