import { requireUser } from "@/server/auth";
import { body, id, route, str } from "@/server/http";
import { deleteFolder, renameFolder } from "@/server/repos/tree";

export const PATCH = route(async (req, p) => {
  const me = await requireUser();
  renameFolder(me.id, id(p.id), str(await body(req), "name", "Name", 100));
});
export const DELETE = route(async (_req, p) => deleteFolder((await requireUser()).id, id(p.id)));
