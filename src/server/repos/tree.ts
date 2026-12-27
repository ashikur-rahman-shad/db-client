import type { Tree, TreeItem } from "@/lib/types";
import { all, get, run, tx } from "../db";
import { HttpError } from "../errors";
import { accessible } from "./connections";

type FolderRow = { id: number; name: string; description: string; parent_id: number | null; position: number };
const folders = (userId: number) => all<FolderRow>("SELECT id, name, description, parent_id, position FROM folders WHERE user_id=?", userId);

export function readTree(userId: number): Tree {
  const fs = folders(userId);
  const connections = accessible(userId);
  const placed = new Map(all<{ connection_id: number; folder_id: number | null; position: number }>(
    "SELECT * FROM placements WHERE user_id=?", userId).map((p) => [p.connection_id, p]));
  const items = [
    ...fs.map((f) => ({ kind: "folder" as const, id: f.id, parentId: f.parent_id, pos: f.position })),
    // Connections never moved by this user go last.
    ...connections.map((c) => ({ kind: "connection" as const, id: c.id, parentId: placed.get(c.id)?.folder_id ?? null, pos: placed.get(c.id)?.position ?? Infinity })),
  ].sort((a, b) => (a.pos === b.pos ? 0 : a.pos - b.pos));
  return {
    folders: fs.map((f) => ({ id: f.id, name: f.name, description: f.description, parentId: f.parent_id })),
    items: items.map(({ pos: _pos, ...i }) => i), connections,
  };
}

/** Saves the whole arrangement: every item with its parent, in display order. */
export function saveTree(userId: number, items: TreeItem[]) {
  tx(() => {
    const mine = new Set(folders(userId).map((f) => f.id));
    const allowed = new Set(accessible(userId).map((c) => c.id));
    const parent = new Map(all<{ id: number; parent_id: number | null }>("SELECT id, parent_id FROM folders WHERE user_id=?", userId).map((f) => [f.id, f.parent_id]));
    for (const i of items) {
      if (i.parentId !== null && !mine.has(i.parentId)) throw new HttpError(400, "Folder not found. Reload the page.");
      if (i.kind === "folder" ? !mine.has(i.id) : !allowed.has(i.id)) continue;
      if (i.kind === "folder") parent.set(i.id, i.parentId);
    }
    for (const id of mine) {
      const seen = new Set<number>();
      for (let p: number | null | undefined = id; p != null; p = parent.get(p)) {
        if (seen.has(p)) throw new HttpError(400, "A folder cannot be inside itself.");
        seen.add(p);
      }
    }
    items.forEach((i, pos) => {
      if (i.kind === "folder" && mine.has(i.id)) run("UPDATE folders SET parent_id=?, position=? WHERE id=?", i.parentId, pos, i.id);
      if (i.kind === "connection" && allowed.has(i.id)) {
        run(`INSERT INTO placements (user_id, connection_id, folder_id, position) VALUES (?,?,?,?)
             ON CONFLICT DO UPDATE SET folder_id = excluded.folder_id, position = excluded.position`, userId, i.id, i.parentId, pos);
      }
    });
  });
}

function own(userId: number, id: number) {
  const f = get<FolderRow>("SELECT * FROM folders WHERE id=? AND user_id=?", id, userId);
  if (!f) throw new HttpError(404, "Folder not found.");
  return f;
}
export function createFolder(userId: number, name: string, parentId: number | null, description = "") {
  if (parentId !== null) own(userId, parentId);
  // Negative positions put new folders on top.
  const min = get<{ p: number | null }>("SELECT min(position) AS p FROM folders WHERE user_id=?", userId)?.p ?? 0;
  return Number(run("INSERT INTO folders (user_id, parent_id, name, description, position) VALUES (?,?,?,?,?)", userId, parentId, name, description, Math.min(min, 0) - 1).lastInsertRowid);
}
export function renameFolder(userId: number, id: number, name: string, description?: string) {
  own(userId, id);
  run("UPDATE folders SET name=?, description=COALESCE(?, description) WHERE id=?", name, description ?? null, id);
}
/** The folder's contents move up to its parent. The caller owns the transaction. */
function dissolve(userId: number, id: number) {
  const f = own(userId, id);
  run("UPDATE folders SET parent_id=? WHERE parent_id=?", f.parent_id, id);
  run("UPDATE placements SET folder_id=? WHERE folder_id=? AND user_id=?", f.parent_id, id, userId);
  run("DELETE FROM folders WHERE id=?", id);
}

/**
 * Deletes folders and connections in one step and returns the deleted connection ids.
 * With `contents`, everything inside the folders goes too, except connections owned by others.
 */
export function deleteItems(userId: number, folderIds: number[], connectionIds: number[], contents: boolean): number[] {
  return tx(() => {
    const doomed = new Set(connectionIds);
    for (const id of folderIds) own(userId, id);
    if (contents) {
      for (const id of folderIds) {
        for (const c of all<{ id: number }>(
          `WITH RECURSIVE f(id) AS (SELECT ?1 UNION SELECT x.id FROM folders x JOIN f ON x.parent_id = f.id)
           SELECT c.id FROM placements p JOIN connections c ON c.id = p.connection_id
           WHERE p.user_id = ?2 AND c.owner_id = ?2 AND p.folder_id IN (SELECT id FROM f)`, id, userId)) doomed.add(c.id);
      }
    }
    for (const id of doomed) {
      if (!run("DELETE FROM connections WHERE id=? AND owner_id=?", id, userId).changes) throw new HttpError(404, "Connection not found, or you are not its owner.");
    }
    // Subfolders are removed by the foreign key; a selected one may already be gone.
    for (const id of folderIds) if (contents) run("DELETE FROM folders WHERE id=?", id); else dissolve(userId, id);
    return [...doomed];
  });
}

export function placeConnection(userId: number, connectionId: number, folderId: number) {
  own(userId, folderId);
  const max = get<{ p: number | null }>("SELECT max(position) AS p FROM placements WHERE user_id=?", userId)?.p ?? 0;
  run("INSERT INTO placements (user_id, connection_id, folder_id, position) VALUES (?,?,?,?)", userId, connectionId, folderId, max + 1);
}
export const ownsFolder = (userId: number, id: number) => !!get("SELECT 1 FROM folders WHERE id=? AND user_id=?", id, userId);
