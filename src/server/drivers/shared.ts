import type { Category, Cell, Column, Edit, Filter, TableAction, TableActionResult, TableInfo, TableSchema, Values } from "@/lib/types";
import { DriverError } from "./types";

/** Collects SQL text and bind values; `mark` renders the nth placeholder. */
export class Params {
  values: unknown[] = [];
  constructor(private mark: (n: number) => string) {}
  add(v: unknown) {
    this.values.push(v);
    return this.mark(this.values.length);
  }
}

export interface Dialect {
  quote(name: string): string;
  params(): Params;
  /** Placeholder for a value of this column, converted from its text form. */
  bind(p: Params, col: Column, value: string): string;
  /** The column as searchable text. */
  asText(col: Column): string;
  /** Case-insensitive LIKE. */
  like(p: Params, text: string, pattern: string): string;
}

const NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const DATEISH = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/;

export function checkNumber(col: Column, v: string) {
  const t = v.trim();
  if (!NUMERIC.test(t)) throw new DriverError(`"${v}" is not a number (${col.name}).`);
  return t;
}
export function checkDate(col: Column, v: string) {
  const t = v.trim().replace("T", " ");
  if (!DATEISH.test(t)) throw new DriverError(`"${v}" is not a date (${col.name}). Use YYYY-MM-DD or YYYY-MM-DD HH:MM:SS.`);
  return t;
}

export function column(columns: Column[], name: string): Column {
  const c = columns.find((x) => x.name === name);
  if (!c) throw new DriverError(`Column "${name}" does not exist. Refresh the table schema.`);
  return c;
}

const escapeLike = (v: string) => v.replace(/[\\%_]/g, "\\$&");
const SIGN = { eq: "=", ne: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" } as const;

export function whereFilters(d: Dialect, p: Params, columns: Column[], filters: Filter[]): string {
  const parts = filters.map((f) => {
    const col = column(columns, f.column);
    const q = d.quote(col.name);
    switch (f.op) {
      case "isNull": return `${q} IS NULL`;
      case "notNull": return `${q} IS NOT NULL`;
      case "contains": return d.like(p, d.asText(col), `%${escapeLike(f.value)}%`);
      case "notContains": return `(${q} IS NULL OR NOT ${d.like(p, d.asText(col), `%${escapeLike(f.value)}%`)})`;
      case "startsWith": return d.like(p, d.asText(col), `${escapeLike(f.value)}%`);
      case "endsWith": return d.like(p, d.asText(col), `%${escapeLike(f.value)}`);
      default: {
        const sign = SIGN[f.op];
        if (!sign) throw new DriverError("Unknown filter.");
        return `${q} ${sign} ${d.bind(p, col, f.value)}`;
      }
    }
  });
  return parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
}

/** Types whose text form does not compare reliably with "=". */
const UNCOMPARABLE = new Set(["json", "binary", "other"]);
const isFloat = (c: Column) => /float|double|real/i.test(c.type);
const isLob = (c: Column) => /clob|long/i.test(c.type);

export function rowMatch(d: Dialect, p: Params, columns: Column[], rowKey: string[], original: Values): string {
  const keys = rowKey.length
    ? rowKey.map((k) => column(columns, k))
    : columns.filter((c) => !UNCOMPARABLE.has(c.category) && !isFloat(c) && !isLob(c));
  if (!keys.length) throw new DriverError("This table has no columns that can identify a row.");
  return keys.map((c) => {
    const v = original[c.name];
    if (v === undefined) throw new DriverError(`Missing original value for "${c.name}".`);
    return v === null ? `${d.quote(c.name)} IS NULL` : `${d.quote(c.name)} = ${d.bind(p, c, v)}`;
  }).join(" AND ");
}

export function editSql(d: Dialect, target: string, columns: Column[], rowKey: string[], edit: Edit) {
  const p = d.params();
  const val = (name: string, v: Cell) => {
    const c = column(columns, name);
    if (c.generated) throw new DriverError(`"${name}" is computed by the database and cannot be set.`);
    if (c.category === "binary") throw new DriverError(`"${name}" holds binary data and cannot be edited here.`);
    return v === null ? "NULL" : d.bind(p, c, v);
  };
  if (edit.type === "insert") {
    const names = Object.keys(edit.values);
    if (!names.length) throw new DriverError("A new row needs at least one value.");
    const vals = names.map((n) => val(n, edit.values[n]));
    return { sql: `INSERT INTO ${target} (${names.map((n) => d.quote(n)).join(", ")}) VALUES (${vals.join(", ")})`, values: p.values };
  }
  if (edit.type === "delete") {
    const where = rowMatch(d, p, columns, rowKey, edit.original);
    return { sql: `DELETE FROM ${target} WHERE ${where}`, values: p.values };
  }
  const names = Object.keys(edit.changes);
  if (!names.length) throw new DriverError("Nothing changed in this row.");
  const set = names.map((n) => `${d.quote(n)} = ${val(n, edit.changes[n])}`).join(", ");
  const where = rowMatch(d, p, columns, rowKey, edit.original);
  return { sql: `UPDATE ${target} SET ${set} WHERE ${where}`, values: p.values };
}

export const NOT_ONE_ROW = (n: number) => n === 0
  ? "This row no longer exists or was changed by someone else. Refresh and try again."
  : `This edit would hit ${n} identical rows, so nothing was saved. The table needs a primary key.`;

/** Runs edits in order; the caller owns the transaction. */
export async function eachEdit(edits: Edit[], fn: (e: Edit) => Promise<number | null>) {
  for (const [i, e] of edits.entries()) {
    try {
      const n = await fn(e);
      if (e.type !== "insert" && n !== null && n !== 1) throw new DriverError(NOT_ONE_ROW(n));
    } catch (err) {
      throw new DriverError((err as Error).message, i);
    }
  }
}

/** Reads allowed values out of `col IN ('a','b')` / `col = ANY (ARRAY['a'::text, ...])` checks. */
export function enumFromCheck(definition: string): { column: string; values: string[] } | null {
  let s = definition.trim().replace(/^CHECK\s*/i, "").replace(/::[a-z_ ]+(\(\d+\))?(\[\])?/gi, "").replace(/_utf8mb4\\?/gi, "").replace(/\\'/g, "'");
  while (s.startsWith("(") && s.endsWith(")") && balanced(s.slice(1, -1))) s = s.slice(1, -1).trim();
  const m = /^\(?["`]?([\w$#]+)["`]?\)?\s*(?:IN\s*\((.*)\)|=\s*ANY\s*\(+\s*ARRAY\s*\[(.*)\]\s*\)+)$/is.exec(s);
  if (!m) return null;
  const list = m[2] ?? m[3];
  if (!/^\s*'(?:[^']|'')*'\s*(,\s*'(?:[^']|'')*'\s*)*$/.test(list)) return null;
  return { column: m[1], values: [...list.matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1].replace(/''/g, "'")) };
}
function balanced(s: string) {
  let d = 0;
  for (const c of s) {
    if (c === "(") d++;
    if (c === ")" && --d < 0) return false;
  }
  return d === 0;
}

export function applyCheckEnums(columns: Column[], checks: string[]) {
  for (const def of checks) {
    const e = enumFromCheck(def);
    const c = e && columns.find((x) => x.name.toLowerCase() === e.column.toLowerCase());
    if (e && c && c.category === "text") {
      c.enumValues = e.values;
      c.category = "enum";
    }
  }
}

/** Primary key, else the first unique index whose columns are all NOT NULL. */
export function pickRowKey(columns: Column[], primaryKey: string[], uniques: string[][]) {
  if (primaryKey.length) return primaryKey;
  return uniques.find((u) => u.length && u.every((n) => columns.some((c) => c.name === n && !c.nullable))) ?? [];
}

/**
 * Replaces estimates with exact counts, many tables per statement to save round trips.
 * Stops when the time budget is spent. `run` gives the counts in order, or null if it took too long.
 */
export async function fillCounts(tables: TableInfo[], from: (table: string) => string, run: (sql: string, count: number) => Promise<number[] | null>, budget = 5_000) {
  const end = Date.now() + budget;
  const known = tables.filter((t) => t.rows !== null);
  const queue: TableInfo[][] = [];
  for (let i = 0; i < known.length; i += 40) queue.push(known.slice(i, i + 40));
  queue.push(...tables.filter((t) => t.rows === null).map((t) => [t])); // never analyzed, may be huge
  while (queue.length && Date.now() < end) {
    const group = queue.shift()!;
    const sql = group.map((t, i) => `SELECT ${i} AS i, COUNT(*) AS n FROM ${from(t.name)}`).join(" UNION ALL ");
    const counts = await run(sql, group.length).catch(() => null);
    if (counts) group.forEach((t, i) => { t.rows = counts[i]; t.estimated = false; });
    else if (group.length > 1) queue.push(...group.map((t) => [t])); // one bad table should not spoil the rest
  }
}

export function categorize(type: string): Category {
  const t = type.toLowerCase();
  if (/^(bool)/.test(t)) return "boolean";
  if (/^(tiny|small|medium|big|large)?int|^integer|^(number|numeric|decimal|dec|float|double|real|binary_|year|oid|bit\b)/.test(t)) return "number";
  if (/^(timestamp|datetime)/.test(t)) return "datetime";
  if (/^date/.test(t)) return "date";
  if (/^time/.test(t)) return "time";
  if (/^json/.test(t)) return "json";
  if (/blob|^bytea|binary|^raw|^long raw|^bfile/.test(t)) return "binary";
  if (/char|text|clob|^string|^uuid|^enum|^set\b|^name|^citext|^long$|^rowid/.test(t)) return "text";
  return "other";
}

/**
 * Runs an action table by table. Failed tables are retried while others succeed,
 * so a parent can go once its child tables are gone.
 */
export async function actOnTables(
  schema: string, action: TableAction, tables: string[], columns: string[], quote: (n: string) => string,
  describe: (t: string) => Promise<TableSchema>, exec: (sql: string) => Promise<unknown>,
): Promise<TableActionResult[]> {
  const errors = new Map<string, string | null>();
  let todo = tables;
  while (todo.length) {
    const failed: string[] = [];
    for (const t of todo) {
      const name = `${quote(schema)}.${quote(t)}`;
      try {
        const { kind, columns: known } = await describe(t);
        if (action === "drop") await exec(`DROP ${kind === "view" ? "VIEW" : "TABLE"} ${name}`);
        else if (kind === "view") throw new DriverError("This only works on tables, not views.");
        else if (action === "truncate") await exec(`TRUNCATE TABLE ${name}`);
        else for (const c of columns) await exec(`ALTER TABLE ${name} DROP COLUMN ${quote(column(known, c).name)}`);
        errors.set(t, null);
      } catch (e) {
        errors.set(t, (e as Error).message);
        failed.push(t);
      }
    }
    if (action !== "drop" || failed.length === todo.length) break;
    todo = failed;
  }
  return tables.map((table) => ({ table, error: errors.get(table) ?? null }));
}

/** Server full: Postgres 53300, MySQL 1040/1203/1226, Oracle listener and session limits. */
export const isFull = (e: unknown) => {
  const { code, message } = e as { code?: string; message?: string };
  return code === "53300" || /^ER_(CON_COUNT_ERROR|TOO_MANY_USER_CONNECTIONS|USER_LIMIT_REACHED)$/.test(code ?? "") || /ORA-(00018|00020|12516|12519|12520|02391)/.test(message ?? "");
};
