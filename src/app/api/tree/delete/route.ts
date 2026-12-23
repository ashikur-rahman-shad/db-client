import { requireUser } from "@/server/auth";
import { dropDriver } from "@/server/drivers";
import { HttpError } from "@/server/errors";
import { body, id, route } from "@/server/http";
import { deleteItems } from "@/server/repos/tree";

export const POST = route(async (req) => {
  const me = await requireUser();
  const { folders, connections, contents } = await body(req);
  if (!Array.isArray(folders) || !Array.isArray(connections)) throw new HttpError(400, "Invalid request.");
  const gone = deleteItems(me.id, folders.map(id), connections.map(id), contents === true);
  gone.forEach(dropDriver);
  return { connections: gone };
});
