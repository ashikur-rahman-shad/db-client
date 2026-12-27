import type { TreeItem } from "./types";

export type Where = "before" | "inside" | "after";
export const same = (a: TreeItem, b: TreeItem) => a.kind === b.kind && a.id === b.id;

/** True when `id` is `folder` or sits somewhere below it. */
export function within(items: TreeItem[], id: number | null, folder: number): boolean {
  for (let p = id; p !== null; p = items.find((i) => i.kind === "folder" && i.id === p)?.parentId ?? null) if (p === folder) return true;
  return false;
}
export function moveItem(items: TreeItem[], item: TreeItem, target: TreeItem | null, where: Where): TreeItem[] {
  if (target && same(item, target)) return items;
  const parentId = !target ? null : where === "inside" ? target.id : target.parentId;
  if (item.kind === "folder" && within(items, parentId, item.id)) return items;
  const rest = items.filter((i) => !same(i, item));
  const at = !target || where === "inside" ? rest.length : rest.findIndex((i) => same(i, target)) + (where === "after" ? 1 : 0);
  return rest.toSpliced(at, 0, { ...item, parentId });
}


export const itemKey = (i: TreeItem) => `${i.kind}${i.id}`;

/** Moves several items together, keeping their order. Items inside a moved folder travel with it. */
export function moveItems(items: TreeItem[], moving: TreeItem[], target: TreeItem | null, where: Where): TreeItem[] {
  if (target && moving.some((m) => same(m, target))) return items;
  const tops = items.filter((i) => moving.some((m) => same(m, i)) && !moving.some((m) => m.kind === "folder" && !same(m, i) && within(items, i.parentId, m.id)));
  return (where === "after" && target ? tops.reverse() : tops).reduce((list, i) => moveItem(list, i, target, where), items);
}

/** Tooltip text: the name, then the description on its own line. */
export const withAbout = (name: string, description?: string) => (description ? `${name}\n${description}` : name);
