import type { Cell, Edit, TableSchema, Values } from "./types";

/** A change waiting to be committed. `original` is the row as it was read. */
export type Pending =
  | { kind: "update"; original: Cell[]; changes: Values }
  | { kind: "delete"; original: Cell[] }
  | { kind: "insert"; values: Values };
export type PendingMap = ReadonlyMap<string, Pending>;

/** Identity of a row across pages. `copy` separates identical rows in tables without a key. */
export function rowId(schema: TableSchema, columns: string[], row: Cell[], copy = 0): string {
  const key = schema.rowKey.length ? schema.rowKey.map((k) => row[columns.indexOf(k)]) : row;
  return JSON.stringify(schema.rowKey.length ? key : [...key, copy]);
}

export function setCell(map: PendingMap, id: string, row: Cell[], columns: string[], column: string, value: Cell): PendingMap {
  const next = new Map(map);
  const old = next.get(id);
  if (old?.kind === "insert") {
    next.set(id, { ...old, values: { ...old.values, [column]: value } });
    return next;
  }
  if (old?.kind === "delete") return map;
  const changes = { ...old?.changes, [column]: value };
  const original = old?.original ?? row;
  if (original[columns.indexOf(column)] === value) delete changes[column]; // back to the original
  if (Object.keys(changes).length) next.set(id, { kind: "update", original, changes });
  else next.delete(id);
  return next;
}

// Deletes first, then updates, then inserts, so freed unique values can be reused.
const ORDER = { delete: 0, update: 1, insert: 2 };
const ordered = (map: PendingMap) => [...map].sort((a, b) => ORDER[a[1].kind] - ORDER[b[1].kind]);

export function toEdits(map: PendingMap, columns: string[]): Edit[] {
  const values = (row: Cell[]): Values => Object.fromEntries(columns.map((c, i) => [c, row[i]]));
  return ordered(map).map(([, p]): Edit =>
    p.kind === "insert" ? { type: "insert", values: p.values }
      : p.kind === "delete" ? { type: "delete", original: values(p.original) }
        : { type: "update", original: values(p.original), changes: p.changes });
}
/** Row ids in the same order as `toEdits`, to locate a failed edit. */
export const editIds = (map: PendingMap) => ordered(map).map(([id]) => id);
