import { AsyncLocalStorage } from "node:async_hooks";
import mysql from "mysql2/promise";
import type { FieldPacket, ResultSetHeader } from "mysql2";
import {
  CONNECT_TIMEOUT, COUNT_TIMEOUT, DriverError, EXACT_COUNT_LIMIT, IDLE_TIMEOUT, MAX_CONNECTIONS, STATEMENT_TIMEOUT,
  type Cell, type Column, type ConnectionParams, type DbDriver, type Edit, type Filter, type QueryOptions,
  type RawResult, type RowsRequest, type TableAction, type TableInfo, type TableSchema,
} from "./types";
import {
  Params, actOnTables, applyCheckEnums, categorize, checkDate, checkNumber, column, eachEdit, editSql, fillCounts, pickRowKey, whereFilters, type Dialect,
} from "./shared";

const quote = (n: string) => `\`${n.replace(/`/g, "``")}\``;
const SYSTEM = ["information_schema", "mysql", "performance_schema", "sys", "__internal_schema"];

/** Every value as text; binary as hex, BIT as a number. */
const typeCast = (doris: boolean) => (
  f: { type: string; buffer(): Buffer | null; string(enc?: string): string | null }, next: () => unknown,
) => {
  const hex = (b: Buffer | null) => b && "0x" + b.toString("hex");
  if (f.type === "BIT") {
    const b = f.buffer();
    return b && BigInt("0x" + (b.toString("hex") || "0")).toString();
  }
  if (f.type === "GEOMETRY") return hex(f.buffer());
  if (f.type === "JSON") return f.string("utf8");
  if (/BLOB|STRING|VARCHAR/.test(f.type)) {
    const v = next(); // a Buffer only for binary columns
    return Buffer.isBuffer(v) ? (doris ? v.toString("utf8") : hex(v)) : v;
  }
  return f.string();
};

/** MySQL, MariaDB, and Doris, which speaks the same protocol with fewer features. */
export class MySqlDriver implements DbDriver {
  private pool: mysql.Pool;
  private doris: boolean;
  private dialect: Dialect;
  private ready = new WeakSet<object>();
  private defaultDb: string;

  constructor(private params: ConnectionParams) {
    const c = params;
    this.doris = c.type === "doris";
    this.defaultDb = c.database;
    this.pool = mysql.createPool({
      host: c.host, port: c.port, user: c.username, password: c.password, database: c.database || undefined,
      ssl: c.ssl === "off" ? undefined : { rejectUnauthorized: c.ssl === "verify" },
      connectionLimit: MAX_CONNECTIONS, maxIdle: 1, idleTimeout: IDLE_TIMEOUT, connectTimeout: CONNECT_TIMEOUT, charset: "utf8mb4",
      typeCast: typeCast(this.doris) as never,
    });
    const text = this.doris ? "STRING" : "CHAR";
    this.dialect = {
      quote,
      params: () => new Params(() => "?"),
      bind: (p, col, v) => {
        // Unquoted numbers keep comparisons exact; a quoted one may be compared as a float.
        if (col.category === "number") return p.add(mysql.raw(checkNumber(col, v)));
        if (col.category === "boolean") return p.add(mysql.raw(/^(1|true)$/i.test(v) ? "1" : "0"));
        if (col.category === "date" || col.category === "datetime") return p.add(checkDate(col, v));
        return p.add(v);
      },
      asText: (col) => `LOWER(CAST(${quote(col.name)} AS ${text}))`,
      like: (p, t, pattern) => `${t} LIKE LOWER(${p.add(pattern)})`,
    };
  }

  close() { return this.pool.end(); }

  private held = new AsyncLocalStorage<mysql.PoolConnection>();
  private broken = new WeakSet<mysql.PoolConnection>();

  async session<T>(fn: () => Promise<T>): Promise<T> {
    if (this.held.getStore()) return fn();
    const c = await this.pool.getConnection();
    try {
      if (!this.ready.has(c.connection)) await this.prepare(c);
      return await this.held.run(c, fn);
    } finally {
      if (this.broken.has(c)) c.destroy(); else c.release();
    }
  }
  private async prepare(c: mysql.PoolConnection) {
    // Backslash escaping must be on, because values are escaped that way.
    if (!this.doris) await c.query("SET SESSION sql_mode = REPLACE(@@SESSION.sql_mode, 'NO_BACKSLASH_ESCAPES', '')").catch((e) => { this.broken.add(c); throw e; });
    // Stops long statements on the server too, not only on our side.
    const s = STATEMENT_TIMEOUT / 1000;
    await c.query(this.doris ? `SET query_timeout = ${s}` : this.params.type === "mariadb" ? `SET SESSION max_statement_time = ${s}` : `SET SESSION max_execution_time = ${s * 1000}`).catch(() => {});
    this.ready.add(c.connection);
  }
  private withConn<T>(fn: (c: mysql.PoolConnection) => Promise<T>): Promise<T> {
    return this.session(async () => {
      const c = this.held.getStore()!;
      try {
        return await fn(c);
      } catch (e) {
        // A rejected statement leaves the connection usable; a timeout or lost link does not.
        const { fatal, errno, code } = e as { fatal?: boolean; errno?: number; code?: string };
        if (fatal || code === "PROTOCOL_SEQUENCE_TIMEOUT" || (!errno && !(e instanceof DriverError))) this.broken.add(c);
        throw e;
      }
    });
  }
  private get free() { return (this.pool.pool as unknown as { _freeConnections: { length: number }; _allConnections: { length: number } }); }
  stats() { return { open: this.free._allConnections.length, idle: this.free._freeConnections.length }; }
  async trim() {
    for (let n = this.stats().idle; n > 0 && this.stats().idle > 0; n--) (await this.pool.getConnection()).destroy();
  }

  private q<T = Record<string, string | null>>(sql: string, values: unknown[] = []) {
    return this.withConn(async (c) => (await c.query({ sql, timeout: STATEMENT_TIMEOUT + 5_000 }, values))[0] as T[]);
  }

  async listSchemas() {
    const rows = await this.q<{ name: string }>("SELECT schema_name AS name FROM information_schema.schemata ORDER BY 1");
    const names = rows.map((r) => r.name).filter((n) => !SYSTEM.includes(n.toLowerCase()));
    const def = names.includes(this.defaultDb) ? this.defaultDb : names.length === 1 ? names[0] : null;
    return names.map((name) => ({ name, isDefault: name === def }));
  }

  async listTables(schema: string) {
    const rows = await this.q<{ name: string; type: string; n: string | null }>(
      `SELECT table_name AS name, table_type AS type, table_rows AS n FROM information_schema.tables
       WHERE table_schema = ? ORDER BY 1`, [schema]);
    const out: TableInfo[] = rows.map((r) => ({
      name: r.name, kind: /VIEW/i.test(r.type) ? "view" : "table", rows: r.n === null ? null : Number(r.n), estimated: true,
    }));
    const todo = out.filter((t) => t.kind === "table" && (t.rows === null || t.rows < EXACT_COUNT_LIMIT));
    await fillCounts(todo, (t) => `${quote(schema)}.${quote(t)}`, (sql, n) => this.counts(sql, [], 3_000, n));
    return out;
  }

  private async counts(sql: string, values: unknown[], ms: number, size = 1): Promise<number[] | null> {
    const s = ms / 1000;
    // The server enforces the limit, which keeps the connection usable afterwards.
    const limited = this.doris ? sql.replace("SELECT", `SELECT /*+ SET_VAR(query_timeout = ${s}) */`)
      : this.params.type === "mariadb" ? `SET STATEMENT max_statement_time = ${s} FOR ${sql}` : sql.replace("SELECT", `SELECT /*+ MAX_EXECUTION_TIME(${ms}) */`);
    try {
      const rows = await this.withConn(async (c) => (await c.query({ sql: limited, timeout: ms + 2_000 }, values))[0] as { i: string; n: string }[]);
      const out = new Array<number>(size).fill(0);
      for (const r of rows) out[Number(r.i)] = Number(r.n);
      return out;
    } catch (e) {
      const { code, errno, message } = e as { code?: string; errno?: number; message: string };
      if (code === "PROTOCOL_SEQUENCE_TIMEOUT" || errno === 3024 || errno === 1969 || (this.doris && /timeout/i.test(message))) return null;
      throw e;
    }
  }

  async describeTable(schema: string, table: string): Promise<TableSchema> {
    const optional = <T>(p: Promise<T[]>) => p.catch(() => [] as T[]); // views missing on some servers
    const at = [schema, table];
    const info = await this.q<{ type: string }>("SELECT table_type AS type FROM information_schema.tables WHERE table_schema = ? AND table_name = ?", at);
    const cols = await this.q<{ name: string; type: string; nullable: string; def: string | null; extra: string | null; comment: string | null; ckey: string | null }>(
        `SELECT column_name AS name, column_type AS type, is_nullable AS nullable, column_default AS def, extra AS extra,
           column_comment AS comment, column_key AS ckey
         FROM information_schema.columns WHERE table_schema = ? AND table_name = ? ORDER BY ordinal_position`, at);
    const idx = await optional(this.q<{ name: string; col: string | null; nonuniq: string; type: string }>(
        `SELECT index_name AS name, column_name AS col, non_unique AS nonuniq, index_type AS type
         FROM information_schema.statistics WHERE table_schema = ? AND table_name = ? ORDER BY index_name, seq_in_index`, at));
    const fks = await optional(this.q<{ name: string; col: string; rs: string; rt: string; rc: string }>(
        `SELECT constraint_name AS name, column_name AS col, referenced_table_schema AS rs, referenced_table_name AS rt, referenced_column_name AS rc
         FROM information_schema.key_column_usage
         WHERE table_schema = ? AND table_name = ? AND referenced_table_name IS NOT NULL ORDER BY constraint_name, ordinal_position`, at));
    const checks = this.doris ? [] : await optional(this.q<{ name: string; def: string }>(
        `SELECT c.constraint_name AS name, c.check_clause AS def FROM information_schema.check_constraints c
         JOIN information_schema.table_constraints t ON t.constraint_schema = c.constraint_schema AND t.constraint_name = c.constraint_name
         WHERE t.constraint_type = 'CHECK' AND t.table_schema = ? AND t.table_name = ?`, at));
    if (!info.length || !cols.length) throw new DriverError(`Table "${table}" does not exist in "${schema}".`);

    const columns: Column[] = cols.map((c) => {
      const isEnum = /^enum\(/i.test(c.type);
      const extra = c.extra ?? "";
      const generated = /(VIRTUAL|STORED|PERSISTENT) GENERATED|^(VIRTUAL|PERSISTENT|STORED)$/i.test(extra);
      return {
        name: c.name, type: isEnum ? "enum" : c.type, category: isEnum ? "enum" : categorize(c.type),
        nullable: c.nullable === "YES", default: c.def === "NULL" ? null : c.def,
        auto: generated || /auto_increment/i.test(extra), generated,
        enumValues: isEnum ? [...c.type.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'")) : null,
        comment: c.comment || null,
      };
    });
    applyCheckEnums(columns, checks.map((c) => c.def));

    const indexes = group(idx, (r) => r.name).map(([name, rs]) => ({
      name, columns: rs.map((r) => r.col ?? "(expression)"), unique: Number(rs[0].nonuniq) === 0, type: rs[0].type,
    }));
    const isView = /VIEW/i.test(info[0].type);
    const dorisKey = cols.filter((c) => /^UNI/i.test(c.ckey ?? "")).map((c) => c.name);
    const primaryKey = this.doris ? dorisKey : indexes.find((i) => i.name === "PRIMARY")?.columns ?? [];
    return {
      kind: isView ? "view" : "table", columns, primaryKey,
      rowKey: this.doris ? dorisKey : pickRowKey(columns, primaryKey, indexes.filter((i) => i.unique).map((i) => i.columns)),
      foreignKeys: group(fks, (r) => r.name).map(([name, rs]) => ({
        name, columns: rs.map((r) => r.col), refSchema: rs[0].rs, refTable: rs[0].rt, refColumns: rs.map((r) => r.rc),
      })),
      constraints: [
        ...(primaryKey.length ? [{ name: "PRIMARY", type: this.doris ? "UNIQUE KEY" : "PRIMARY KEY", definition: `(${primaryKey.join(", ")})` }] : []),
        ...indexes.filter((i) => i.unique && i.name !== "PRIMARY").map((i) => ({ name: i.name, type: "UNIQUE", definition: `(${i.columns.join(", ")})` })),
        ...checks.map((c) => ({ name: c.name, type: "CHECK", definition: c.def })),
      ],
      indexes,
      editBlocked: isView ? "Views are read-only here."
        : this.doris && !dorisKey.length ? "Doris can only change rows in UNIQUE KEY tables. You can still add rows." : null,
    };
  }

  async fetchRows(schema: string, table: string, meta: TableSchema, req: RowsRequest) {
    const p = this.dialect.params();
    const where = whereFilters(this.dialect, p, meta.columns, req.filters);
    const order = [
      ...(req.sort ? [`${quote(column(meta.columns, req.sort.column).name)} ${req.sort.dir === "desc" ? "DESC" : "ASC"}`] : []),
      ...meta.rowKey.filter((k) => k !== req.sort?.column).map(quote),
    ];
    const sql = `SELECT ${meta.columns.map((c) => quote(c.name)).join(", ")} FROM ${quote(schema)}.${quote(table)}${where}` +
      (order.length ? ` ORDER BY ${order.join(", ")}` : "") +
      ` LIMIT ${req.pageSize + 1} OFFSET ${req.page * req.pageSize}`;
    const rows = await this.withConn(async (c) =>
      (await c.query({ sql, rowsAsArray: true, timeout: STATEMENT_TIMEOUT + 5_000 }, p.values))[0] as unknown as Cell[][]);
    return { columns: meta.columns.map((c) => c.name), rows: rows.slice(0, req.pageSize), hasMore: rows.length > req.pageSize };
  }

  countRows(schema: string, table: string, meta: TableSchema, filters: Filter[]) {
    const p = this.dialect.params();
    const where = whereFilters(this.dialect, p, meta.columns, filters);
    return this.counts(`SELECT 0 AS i, count(*) AS n FROM ${quote(schema)}.${quote(table)}${where}`, p.values, COUNT_TIMEOUT).then((n) => n && n[0]);
  }

  applyEdits(schema: string, table: string, meta: TableSchema, edits: Edit[]) {
    const target = `${quote(schema)}.${quote(table)}`;
    if (this.doris && meta.editBlocked && edits.some((e) => e.type !== "insert")) throw new DriverError(meta.editBlocked);
    return this.withConn(async (c) => {
      try {
        if (!this.doris) await c.beginTransaction();
        await eachEdit(edits, async (e) => {
          const { sql, values } = editSql(this.dialect, target, meta.columns, meta.rowKey, e);
          const [r] = await c.query({ sql, timeout: STATEMENT_TIMEOUT + 5_000 }, values);
          return this.doris ? null : (r as ResultSetHeader).affectedRows;
        });
        if (!this.doris) await c.commit();
      } catch (e) {
        // If the rollback fails, dropping the connection rolls back.
        if (!this.doris) await c.rollback().catch(() => this.broken.add(c));
        throw e;
      }
    });
  }

  tableAction(schema: string, action: TableAction, tables: string[], columns: string[]) {
    return actOnTables(schema, action, tables, columns, quote, (t) => this.describeTable(schema, t), (sql) => this.q(sql));
  }

  runQuery(schema: string, sql: string, opts: QueryOptions): Promise<RawResult> {
    return this.withConn(async (c) => {
      try {
        await c.query(`USE ${quote(schema)}`);
        await c.query(`SET SESSION sql_select_limit = ${opts.maxRows + 1}`);
        if (opts.readOnly && !this.doris) await c.query("START TRANSACTION READ ONLY");
        const [r, fields] = await c.query({ sql, rowsAsArray: true, timeout: STATEMENT_TIMEOUT + 5_000 });
        if (Array.isArray(r)) {
          return { columns: (fields as FieldPacket[]).map((f) => f.name), rows: r as unknown as Cell[][], affected: null };
        }
        return { columns: [], rows: [], affected: (r as ResultSetHeader).affectedRows };
      } catch (e) {
        if (!(e as { errno?: number }).errno) this.broken.add(c);
        throw e;
      } finally {
        await this.resetSession(c);
      }
    });
  }

  /** Clears USE, limits, variables, temporary tables and open transactions, but keeps the connection. */
  private async resetSession(c: mysql.PoolConnection) {
    this.ready.delete(c.connection);
    if (this.doris || this.broken.has(c)) return void this.broken.add(c);
    const { username: user, password, database } = this.params;
    await c.changeUser({ user, password, database: database || undefined }).catch(() => this.broken.add(c));
  }
}

function group<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return [...m];
}
