import { ownConnection } from "@/server/access";
import { HttpError } from "@/server/errors";
import { body, id, route } from "@/server/http";
import { listShares, removeShare, saveShare } from "@/server/repos/connections";

export const GET = route(async (_req, p) => listShares((await ownConnection(p.id)).id));

export const PUT = route(async (req, p) => {
  const row = await ownConnection(p.id);
  const b = await body(req);
  if (!!b.userId === !!b.groupId) throw new HttpError(400, "Choose a user or a group.");
  if (b.userId === row.owner_id) throw new HttpError(400, "You already own this connection.");
  saveShare(row.id, b.userId ? { userId: id(b.userId) } : { groupId: id(b.groupId) }, b.write === true, b.update === true);
  return listShares(row.id);
});
export const DELETE = route(async (req, p) => {
  const row = await ownConnection(p.id);
  removeShare(row.id, id(req.nextUrl.searchParams.get("share")));
  return listShares(row.id);
});
