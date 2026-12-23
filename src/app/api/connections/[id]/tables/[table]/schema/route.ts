import { openConnection, schemaOf } from "@/server/access";
import { route } from "@/server/http";
import { tableSchema } from "@/server/metadata";

export const GET = route(async (req, p) => {
  const o = await openConnection(p.id);
  return tableSchema(o, schemaOf(o, req), p.table, req.nextUrl.searchParams.has("refresh"));
});
