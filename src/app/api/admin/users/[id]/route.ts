import { hashPassword, requireAdmin } from "@/server/auth";
import { body, id, password, route } from "@/server/http";
import { rejectSuperadmin } from "@/server/superadmin";
import { resetPassword, setAdmin } from "@/server/repos/users";

export const PATCH = route(async (req, p) => {
  await requireAdmin();
  const b = await body(req);
  rejectSuperadmin(id(p.id));
  if ("password" in b) resetPassword(id(p.id), await hashPassword(password(b)));
  if (typeof b.isAdmin === "boolean") setAdmin(id(p.id), b.isAdmin);
});
