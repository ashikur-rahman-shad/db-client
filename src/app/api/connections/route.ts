import { requireUser } from "@/server/auth";
import { body, route } from "@/server/http";
import { insertConnection } from "@/server/repos/connections";
import { checkedInput } from "@/server/save-connection";

export const POST = route(async (req) => {
  const me = await requireUser();
  return { id: insertConnection(me.id, await checkedInput(await body(req))) };
});
