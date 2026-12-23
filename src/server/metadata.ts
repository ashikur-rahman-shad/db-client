import type { Cached, TableAction, TableInfo, TableSchema } from "@/lib/types";
import { dbCall, type Opened } from "./access";
import { get, run } from "./db";

async function cached<T>(o: Opened, schema: string, table: string, refresh: boolean, fetch: () => Promise<T>): Promise<Cached<T>> {
  const on = o.summary.cacheEnabled;
  if (on && !refresh) {
    const hit = get<{ payload: string; fetched_at: number }>(
      "SELECT payload, fetched_at FROM metadata_cache WHERE connection_id=? AND schema_name=? AND table_name=?", o.row.id, schema, table);
    if (hit) return { data: JSON.parse(hit.payload), fetchedAt: hit.fetched_at };
  }
  const data = await dbCall(fetch);
  const fetchedAt = Date.now();
  // The version check drops results from before the connection was edited.
  if (on) {
    run(`INSERT OR REPLACE INTO metadata_cache SELECT id, ?, ?, ?, ? FROM connections WHERE id = ? AND version = ?`,
      schema, table, JSON.stringify(data), fetchedAt, o.row.id, o.row.version);
  }
  return { data, fetchedAt };
}

export const tableList = (o: Opened, schema: string, refresh = false) =>
  cached<TableInfo[]>(o, schema, "", refresh, () => o.driver.listTables(schema));

export const tableSchema = (o: Opened, schema: string, table: string, refresh = false) =>
  cached<TableSchema>(o, schema, table, refresh, () => o.driver.describeTable(schema, table));

/** Keeps the cached list in step with a count we just did anyway. */
export function rememberCount(o: Opened, schema: string, table: string, rows: number) {
  const hit = get<{ payload: string }>("SELECT payload FROM metadata_cache WHERE connection_id=? AND schema_name=? AND table_name=''", o.row.id, schema);
  if (!hit) return;
  const list = JSON.parse(hit.payload) as TableInfo[];
  const t = list.find((x) => x.name === table);
  if (!t || (t.rows === rows && !t.estimated)) return;
  t.rows = rows;
  t.estimated = false;
  run("UPDATE metadata_cache SET payload=? WHERE connection_id=? AND schema_name=? AND table_name=''", JSON.stringify(list), o.row.id, schema);
}
export const clearMetadata = (connectionId: number) => run("DELETE FROM metadata_cache WHERE connection_id=?", connectionId);

/** Applies a finished table action to the cache, so nothing needs to be read again. */
export function afterTableAction(o: Opened, schema: string, action: TableAction, tables: string[]) {
  const key = [o.row.id, schema] as const;
  if (action !== "truncate") for (const t of tables) run("DELETE FROM metadata_cache WHERE connection_id=? AND schema_name=? AND table_name=?", ...key, t);
  const hit = get<{ payload: string }>("SELECT payload FROM metadata_cache WHERE connection_id=? AND schema_name=? AND table_name=''", ...key);
  if (!hit || action === "dropColumns") return;
  const list = JSON.parse(hit.payload) as TableInfo[];
  const next = action === "drop" ? list.filter((t) => !tables.includes(t.name))
    : list.map((t) => (tables.includes(t.name) ? { ...t, rows: 0, estimated: false } : t));
  run("UPDATE metadata_cache SET payload=? WHERE connection_id=? AND schema_name=? AND table_name=''", JSON.stringify(next), ...key);
}
