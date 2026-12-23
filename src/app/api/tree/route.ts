import type { TreeItem } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { HttpError } from "@/server/errors";
import { body, route } from "@/server/http";
import { readTree, saveTree } from "@/server/repos/tree";

export const GET = route(async () => readTree((await requireUser()).id));

export const PUT = route(async (req) => {
  const me = await requireUser();
  const { items } = await body(req);
  const ok = Array.isArray(items) && items.every((i) => i && (i.kind === "folder" || i.kind === "connection") &&
    Number.isInteger(i.id) && (i.parentId === null || Number.isInteger(i.parentId)));
  if (!ok) throw new HttpError(400, "Invalid request.");
  saveTree(me.id, items as TreeItem[]);
  return readTree(me.id);
});
