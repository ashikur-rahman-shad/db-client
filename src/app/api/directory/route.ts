import { requireUser } from "@/server/auth";
import { route } from "@/server/http";
import { listGroups, listUsers } from "@/server/repos/users";

/** Names to share with. Any signed-in user needs this. */
export const GET = route(async () => {
  const me = await requireUser();
  return {
    users: listUsers().filter((u) => u.id !== me.id).map((u) => ({ id: u.id, label: `${u.name} (${u.email})` })),
    groups: listGroups().map((g) => ({ id: g.id, label: g.name })),
  };
});
