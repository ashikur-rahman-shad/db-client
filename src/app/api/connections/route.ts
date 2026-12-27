import { requireUser } from "@/server/auth";
import { body, route } from "@/server/http";
import { insertConnection } from "@/server/repos/connections";
import { ownsFolder, placeConnection } from "@/server/repos/tree";
import { checkedInput } from "@/server/save-connection";

export const POST = route(async (req) => {
  const me = await requireUser();
  const b = await body(req);
  const cid = insertConnection(me.id, await checkedInput(b, me.id));
  // The folder may have been deleted meanwhile; the connection then lands at the top level.
  const folder = Number(b.folderId);
  if (folder && ownsFolder(me.id, folder)) placeConnection(me.id, cid, folder);
  return { id: cid };
});
