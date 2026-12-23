import type { Cell, Edit, Filter, Sort, Values } from "@/lib/types";
import { OP_LABELS } from "@/lib/filters";
import { HttpError } from "./errors";

const bad = () => new HttpError(400, "Invalid request.");
const obj = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw bad();
  return v as Record<string, unknown>;
};

export function readFilters(v: unknown): Filter[] {
  if (!Array.isArray(v) || v.length > 200) throw bad();
  return v.map((f) => {
    const { column, op, value } = obj(f);
    if (typeof column !== "string" || typeof value !== "string" || typeof op !== "string" || !Object.hasOwn(OP_LABELS, op)) throw bad();
    return { column, op: op as Filter["op"], value };
  });
}
export function readSort(v: unknown): Sort | null {
  if (v == null) return null;
  const { column, dir } = obj(v);
  if (typeof column !== "string") throw bad();
  return { column, dir: dir === "desc" ? "desc" : "asc" };
}
function values(v: unknown): Values {
  const o = obj(v);
  for (const x of Object.values(o)) if (x !== null && typeof x !== "string") throw bad();
  return o as Record<string, Cell>;
}
export function readEdits(v: unknown): Edit[] {
  if (!Array.isArray(v) || !v.length) throw new HttpError(400, "There is nothing to commit.");
  if (v.length > 5000) throw new HttpError(400, "Commit at most 5,000 rows at a time.");
  return v.map((x) => {
    const e = obj(x);
    if (e.type === "insert") return { type: "insert", values: values(e.values) };
    if (e.type === "delete") return { type: "delete", original: values(e.original) };
    if (e.type === "update") return { type: "update", original: values(e.original), changes: values(e.changes) };
    throw bad();
  });
}
