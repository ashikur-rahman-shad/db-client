import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import Cursor from "pg-cursor";
import {
  CONNECT_TIMEOUT, COUNT_TIMEOUT, DriverError, EXACT_COUNT_LIMIT, IDLE_TIMEOUT, MAX_CONNECTIONS, STATEMENT_TIMEOUT,
  type Cell, type Column, type ConnectionParams, type DbDriver, type Edit, type Filter, type QueryOptions,
  type RawResult, type RowsRequest, type TableAction, type TableInfo, type TableSchema,
} from "./types";
import {
  Params, applyCheckEnums, categorize, eachEdit, editSql, fillCounts, pickRowKey, whereFilters, checkNumber, column, type Dialect,
} from "./shared";

const quote = (n: string) => `"${n.replace(/"/g, '""')}"`;
const BOOL_OID = 16;
/** Keep the server's own text form, so nothing is rounded or shifted. */
const textTypes = {
  getTypeParser: (oid: number) => (v: string) => (oid === BOOL_OID ? (v === "t" ? "true" : "false") : v),
} as unknown as pg.CustomTypesConfig;

const dialect: Dialect = {
  quote,
  params: () => new Params((n) => `$${n}`),
  bind: (p, col, v) => p.add(col.category === "number" && !/int|oid|bit/i.test(col.type) && /^(nan|-?infinity)$/i.test(v) ? v
    : col.category === "number" && !/^bit/.test(col.type) ? checkNumber(col, v) : v),
  asText: (col) => `${quote(col.name)}::text`,
  like: (p, text, pattern) => `${text} ILIKE ${p.add(pattern)}`,
};

export class PostgresDriver implements DbDriver {
  private pool: pg.Pool;

  constructor(c: ConnectionParams) {
    this.pool = new pg.Pool({
      host: c.host, port: c.port, user: c.username, password: c.password, database: c.database,
      ssl: c.ssl === "off" ? false : { rejectUnauthorized: c.ssl === "verify" },
      max: MAX_CONNECTIONS, min: 1, idleTimeoutMillis: IDLE_TIMEOUT, connectionTimeoutMillis: CONNECT_TIMEOUT,
      statement_timeout: STATEMENT_TIMEOUT, application_name: "db-client",
    });
    this.pool.on("error", () => {}); // idle connection dropped; the pool replaces it
  }

  close() { return this.pool.end(); }

  private async q<T = Record<string, string>>(text: string, values: unknown[] = []) {
    return (await this.simple({ text, values })).rows as T[];
  }

  private held = new AsyncLocalStorage<pg.PoolClient>();
  private broken = new WeakSet<pg.PoolClient>();

  async session<T>(fn: () => Promise<T>): Promise<T> {
    if (this.held.getStore()) return fn();
    const c = await this.pool.connect();
    try {
      return await this.held.run(c, fn);
    } finally {
      c.release(this.broken.has(c));
    }
  }
  private lease<T>(fn: (c: pg.PoolClient) => Promise<T>) {
    return this.session(() => fn(this.held.getStore()!));
  }
  stats() { return { open: this.pool.totalCount, idle: this.pool.idleCount }; }
  async trim() {
    for (let n = this.pool.idleCount; n > 0 && this.pool.idleCount > 0; n--) (await this.pool.connect()).release(true);
  }

  private simple(config: pg.QueryConfig | pg.QueryArrayConfig) {
    return this.lease((c) => c.query(config as pg.QueryConfig));
  }

  private withClient<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    return this.lease(async (c) => {
      try {
        return await fn(c);
      } finally {
        // Roll back whatever is open and drop session state such as search_path.
        await c.query("ROLLBACK").then(() => c.query("DISCARD ALL")).catch(() => this.broken.add(c));
      }
    });
  }

  async listSchemas() {
    const rows = await this.q<{ name: string; cur: boolean }>(
      `SELECT nspname AS name, nspname = COALESCE(current_schema(), 'public') AS cur FROM pg_namespace
       WHERE has_schema_privilege(oid, 'USAGE') AND nspname !~ '^pg_' AND nspname <> 'information_schema' ORDER BY 1`);
    return rows.map((r) => ({ name: r.name, isDefault: r.cur }));
  }

  async listTables(schema: string) {
    const rows = await this.q<{ name: string; relkind: string; n: number; readable: boolean }>(
      `SELECT c.relname AS name, c.relkind, has_table_privilege(c.oid, 'SELECT') AS readable,
         CASE WHEN c.relkind = 'p' THEN (SELECT CASE WHEN bool_or(k.reltuples < 0) THEN -1 ELSE COALESCE(sum(k.reltuples), 0) END
                 FROM pg_partition_tree(c.oid) t JOIN pg_class k ON k.oid = t.relid WHERE t.isleaf)
              ELSE c.reltuples END::float8 AS n
       FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
       WHERE s.nspname = $1 AND c.relkind IN ('r','p','v','m','f') ORDER BY 1`, [schema]);
    const out: TableInfo[] = rows.map((r) => ({
      name: r.name, kind: r.relkind === "v" || r.relkind === "m" ? "view" : "table",
      rows: r.relkind === "v" || r.relkind === "f" || r.n < 0 ? null : Math.round(r.n), estimated: true,
    }));
    const todo = out.filter((t, i) => rows[i].readable && t.kind === "table" && rows[i].relkind !== "f" && (t.rows === null || t.rows < EXACT_COUNT_LIMIT));
    await fillCounts(todo, (t) => `${quote(schema)}.${quote(t)}`, (sql, n) => this.counts(sql, [], 3_000, n));
    return out;
  }

  private counts(sql: string, values: unknown[], ms: number, size = 1): Promise<number[] | null> {
    return this.withClient(async (c) => {
      await c.query("BEGIN READ ONLY");
      await c.query(`SET LOCAL statement_timeout = ${ms}`);
      const out = new Array<number>(size).fill(0);
      for (const r of (await c.query(sql, values)).rows) out[Number(r.i)] = Number(r.n);
      return out;
    }).catch((e) => {
      if (e.code === "57014") return null; // timed out
      throw e;
    });
  }

  async describeTable(schema: string, table: string): Promise<TableSchema> {
    const [rel] = await this.q<{ oid: string; relkind: string }>(
      `SELECT c.oid::text AS oid, c.relkind FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
       WHERE s.nspname = $1 AND c.relname = $2 AND c.relkind IN ('r','p','v','m','f')`, [schema, table]);
    if (!rel) throw new DriverError(`Table "${table}" does not exist in "${schema}".`);
    const cols = await this.q<{ name: string; type: string; base: string; notnull: boolean; def: string | null; identity: string; generated: string; comment: string | null; labels: string[] | null }>(
        `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
           format_type(CASE WHEN t.typtype = 'd' THEN t.typbasetype ELSE t.oid END, NULL) AS base,
           (a.attnotnull OR t.typnotnull) AS "notnull", pg_get_expr(d.adbin, d.adrelid) AS def, a.attidentity AS identity,
           a.attgenerated AS generated, col_description(a.attrelid, a.attnum) AS comment,
           (SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) FROM pg_enum e
             WHERE e.enumtypid = CASE WHEN t.typtype = 'd' THEN t.typbasetype ELSE t.oid END) AS labels
         FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
         LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
         WHERE a.attrelid = $1::oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [rel.oid]);
    const cons = await this.q<{ name: string; contype: string; def: string; cols: string[] | null; ref_schema: string | null; ref_table: string | null; ref_cols: string[] | null }>(
        `SELECT k.conname AS name, k.contype, pg_get_constraintdef(k.oid) AS def,
           (SELECT array_agg(a.attname::text ORDER BY x.o) FROM unnest(k.conkey) WITH ORDINALITY x(n, o)
             JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) AS cols,
           rn.nspname AS ref_schema, rc.relname AS ref_table,
           (SELECT array_agg(a.attname::text ORDER BY x.o) FROM unnest(k.confkey) WITH ORDINALITY x(n, o)
             JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = x.n) AS ref_cols
         FROM pg_constraint k LEFT JOIN pg_class rc ON rc.oid = k.confrelid LEFT JOIN pg_namespace rn ON rn.oid = rc.relnamespace
         WHERE k.conrelid = $1::oid ORDER BY k.contype, k.conname`, [rel.oid]);
    const idx = await this.q<{ name: string; uniq: boolean; plain: boolean; method: string; cols: string[] }>(
        `SELECT i.relname AS name, x.indisunique AS uniq, (x.indpred IS NULL AND x.indexprs IS NULL AND x.indisvalid) AS plain, am.amname AS method,
           (SELECT array_agg(COALESCE(a.attname::text, pg_get_indexdef(x.indexrelid, n, true)) ORDER BY n)
             FROM generate_series(1, x.indnkeyatts) n
             LEFT JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = x.indkey[n - 1] AND x.indkey[n - 1] > 0) AS cols
         FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_am am ON am.oid = i.relam
         WHERE x.indrelid = $1::oid ORDER BY x.indisprimary DESC, i.relname`, [rel.oid]);
    const columns: Column[] = cols.map((c) => ({
      name: c.name, type: c.type,
      category: c.labels ? "enum" : c.base.endsWith("[]") ? "other" : categorize(c.base),
      nullable: !c.notnull, default: c.generated ? null : c.def,
      auto: !!c.identity || !!c.generated || !!c.def?.startsWith("nextval("), generated: !!c.generated || c.identity === "a",
      enumValues: c.labels, comment: c.comment,
    }));
    const checks = cons.filter((k) => k.contype === "c");
    applyCheckEnums(columns, checks.map((k) => k.def));
    const primaryKey = cons.find((k) => k.contype === "p")?.cols ?? [];
    const isView = rel.relkind === "v" || rel.relkind === "m";
    const kinds: Record<string, string> = { p: "PRIMARY KEY", u: "UNIQUE", c: "CHECK", x: "EXCLUDE", n: "NOT NULL", t: "TRIGGER" };
    return {
      kind: isView ? "view" : "table", columns, primaryKey,
      rowKey: pickRowKey(columns, primaryKey, idx.filter((i) => i.uniq && i.plain).map((i) => i.cols)),
      foreignKeys: cons.filter((k) => k.contype === "f").map((k) => ({
        name: k.name, columns: k.cols ?? [], refSchema: k.ref_schema!, refTable: k.ref_table!, refColumns: k.ref_cols ?? [],
      })),
      constraints: cons.filter((k) => k.contype !== "f" && k.contype !== "n").map((k) => ({ name: k.name, type: kinds[k.contype] ?? k.contype, definition: k.def })),
      indexes: idx.map((i) => ({ name: i.name, columns: i.cols, unique: i.uniq, type: i.method })),
      editBlocked: isView ? "Views are read-only here." : null,
    };
  }

  async fetchRows(schema: string, table: string, meta: TableSchema, req: RowsRequest) {
    const p = dialect.params();
    const where = whereFilters(dialect, p, meta.columns, req.filters);
    const order = [
      ...(req.sort ? [`${quote(column(meta.columns, req.sort.column).name)} ${req.sort.dir === "desc" ? "DESC" : "ASC"}`] : []),
      ...meta.rowKey.filter((k) => k !== req.sort?.column).map(quote),
    ];
    const list = meta.columns.map((c) => quote(c.name)).join(", ");
    const text = `SELECT ${list} FROM ${quote(schema)}.${quote(table)}${where}` +
      (order.length ? ` ORDER BY ${order.join(", ")}` : "") +
      ` LIMIT ${req.pageSize + 1} OFFSET ${req.page * req.pageSize}`;
    const r = await this.simple({ text, values: p.values, rowMode: "array", types: textTypes });
    const rows = r.rows as unknown as Cell[][];
    return { columns: meta.columns.map((c) => c.name), rows: rows.slice(0, req.pageSize), hasMore: rows.length > req.pageSize };
  }

  countRows(schema: string, table: string, meta: TableSchema, filters: Filter[]) {
    const p = dialect.params();
    const where = whereFilters(dialect, p, meta.columns, filters);
    return this.counts(`SELECT 0 AS i, count(*) AS n FROM ${quote(schema)}.${quote(table)}${where}`, p.values, COUNT_TIMEOUT).then((n) => n && n[0]);
  }

  applyEdits(schema: string, table: string, meta: TableSchema, edits: Edit[]) {
    const target = `${quote(schema)}.${quote(table)}`;
    return this.withClient(async (c) => {
      await c.query("BEGIN");
      await eachEdit(edits, async (e) => {
        const { sql, values } = editSql(dialect, target, meta.columns, meta.rowKey, e);
        return (await c.query(sql, values)).rowCount;
      });
      await c.query("COMMIT");
    });
  }

  /** One transaction: related tables go together, and a failure changes nothing. */
  async tableAction(schema: string, action: TableAction, tables: string[], columns: string[]) {
    const kinds = new Map((await this.q<{ name: string; relkind: string }>(
      `SELECT c.relname AS name, c.relkind FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
       WHERE s.nspname = $1 AND c.relname = ANY($2) AND c.relkind IN ('r','p','v','m','f')`, [schema, tables])).map((r) => [r.name, r.relkind]));
    const missing = tables.find((t) => !kinds.has(t));
    if (missing !== undefined) throw new DriverError(`Table "${missing}" does not exist in "${schema}".`);
    const of = (...k: string[]) => tables.filter((t) => k.includes(kinds.get(t)!)).map((t) => `${quote(schema)}.${quote(t)}`).join(", ");
    if (action !== "drop" && of("v", "m")) throw new DriverError("This only works on tables, not views.");
    const sql = action === "truncate" ? [`TRUNCATE TABLE ${of("r", "p", "f")}`]
      : action === "dropColumns" ? tables.map((t) => `ALTER TABLE ${quote(schema)}.${quote(t)} ${columns.map((c) => `DROP COLUMN ${quote(c)}`).join(", ")}`)
      : ([["VIEW", of("v")], ["MATERIALIZED VIEW", of("m")], ["TABLE", of("r", "p")], ["FOREIGN TABLE", of("f")]] as const).filter(([, l]) => l).map(([k, l]) => `DROP ${k} ${l}`);
    await this.withClient(async (c) => {
      await c.query("BEGIN");
      for (const s of sql) await c.query(s);
      await c.query("COMMIT");
    });
    return tables.map((table) => ({ table, error: null }));
  }

  runQuery(schema: string, sql: string, opts: QueryOptions): Promise<RawResult> {
    return this.withClient(async (c) => {
      await c.query(`SET search_path TO ${quote(schema)}, public`);
      if (opts.readOnly) await c.query("BEGIN READ ONLY");
      const cur = c.query(new Cursor(sql, [], { rowMode: "array", types: textTypes } as never));
      type Res = { fields: { name: string }[]; command: string | null; rowCount: number | null };
      const { rows, result } = await new Promise<{ rows: Cell[][]; result: Res }>((ok, fail) =>
        cur.read(opts.maxRows + 1, (err: Error | undefined, rows: unknown[], result?: unknown) =>
          err ? fail(err) : ok({ rows: rows as Cell[][], result: (result ?? (cur as unknown as { _result: Res })._result) as Res })));
      await cur.close();
      const fields = result.fields ?? [];
      return { columns: fields.map((f) => f.name), rows, affected: fields.length ? null : result.rowCount };
    });
  }
}
