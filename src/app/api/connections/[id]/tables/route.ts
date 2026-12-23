import { openConnection, schemaOf } from "@/server/access";
import { route } from "@/server/http";
import { tableList } from "@/server/metadata";

export const GET = route(async (req, p) => {
  const o = await openConnection(p.id);
  return tableList(o, schemaOf(o, req), req.nextUrl.searchParams.has("refresh"));
});
