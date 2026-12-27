import { requireUser } from "@/server/auth";
import { body, description, id, route, str } from "@/server/http";
import { renameFolder } from "@/server/repos/tree";

export const PATCH = route(async (req, p) => {
  const me = await requireUser();
  const b = await body(req);
  renameFolder(me.id, id(p.id), str(b, "name", "Name", 100), description(b));
});
