import { ownConnection } from "@/server/access";
import { requireUser } from "@/server/auth";
import { body, route } from "@/server/http";
import { testConnection } from "@/server/save-connection";

export const POST = route(async (req) => {
  const me = await requireUser();
  const b = await body(req);
  const stored = b.id ? (await ownConnection(String(b.id))).password : undefined;
  return { schemas: await testConnection(b, me.id, stored) };
});
