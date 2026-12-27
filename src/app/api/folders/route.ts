import { requireUser } from "@/server/auth";
import { body, description, id, route, str } from "@/server/http";
import { createFolder } from "@/server/repos/tree";

export const POST = route(async (req) => {
  const me = await requireUser();
  const b = await body(req);
  return { id: createFolder(me.id, str(b, "name", "Name", 100), b.parentId == null ? null : id(b.parentId), description(b)) };
});
