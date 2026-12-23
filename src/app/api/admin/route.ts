import { requireAdmin } from "@/server/auth";
import { route } from "@/server/http";
import { listGroups, listUsers } from "@/server/repos/users";

export const GET = route(async () => {
  await requireAdmin();
  return { users: listUsers(), groups: listGroups() };
});
