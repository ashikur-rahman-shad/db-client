import { requireAdmin } from "@/server/auth";
import { body, route, str } from "@/server/http";
import { createGroup } from "@/server/repos/users";

export const POST = route(async (req) => {
  await requireAdmin();
  return { id: createGroup(str(await body(req), "name", "Name", 100)) };
});
