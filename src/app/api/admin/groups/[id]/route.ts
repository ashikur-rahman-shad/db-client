import { requireAdmin } from "@/server/auth";
import { body, id, route, str } from "@/server/http";
import { deleteGroup, renameGroup, setMember } from "@/server/repos/users";

export const PATCH = route(async (req, p) => {
  await requireAdmin();
  const b = await body(req);
  if ("name" in b) renameGroup(id(p.id), str(b, "name", "Name", 100));
  if ("userId" in b) setMember(id(p.id), id(b.userId), b.member === true);
});
export const DELETE = route(async (_req, p) => {
  await requireAdmin();
  deleteGroup(id(p.id));
});
