import { AsyncLocalStorage } from "node:async_hooks";
import oracledb from "oracledb";
import {
  COUNT_TIMEOUT, DriverError, EXACT_COUNT_LIMIT, IDLE_TIMEOUT, MAX_CONNECTIONS, STATEMENT_TIMEOUT,
  type Cell, type Column, type ConnectionParams, type DbDriver, type Edit, type Filter, type QueryOptions,
  type RawResult, type RowsRequest, type TableAction, type TableInfo, type TableSchema,
} from "./types";
import {
  Params, actOnTables, applyCheckEnums, categorize, checkDate, checkNumber, column, eachEdit, editSql, fillCounts, pickRowKey, whereFilters, type Dialect,
} from "./shared";

const quote = (n: string) => {
  if (n.includes('"')) throw new DriverError("Oracle names cannot contain a double quote.");
  return `"${n}"`;
};
const TS = "YYYY-MM-DD HH24:MI:SS.FF";
const isTz = (c: Column) => /WITH( LOCAL)? TIME ZONE/i.test(c.type);
const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const fmtDate = (d: Date) => {
  const ms = d.getMilliseconds();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${ms ? "." + pad(ms, 3) : ""}`;
};

/** Every value as text. */
const fetchTypeHandler = (m: { dbType?: unknown }) => {
  switch (m.dbType) {
    case oracledb.DB_TYPE_NUMBER: case oracledb.DB_TYPE_BINARY_DOUBLE: case oracledb.DB_TYPE_BINARY_FLOAT:
    case oracledb.DB_TYPE_CLOB: case oracledb.DB_TYPE_NCLOB: case oracledb.DB_TYPE_LONG: case oracledb.DB_TYPE_ROWID:
      return { type: oracledb.STRING };
    case oracledb.DB_TYPE_BLOB:
      return { type: oracledb.BUFFER, converter: (v: Buffer | null) => v && "0x" + v.toString("hex") };
    default:
      return { converter: toText };
  }
};
function toText(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (v instanceof Date) return fmtDate(v);
  if (Buffer.isBuffer(v)) return "0x" + v.toString("hex");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Text form used when reading rows. It round-trips through `bind`. */
export function selectExpr(c: Column) {
  const q = quote(c.name);
  if (/^DATE$/i.test(c.type)) return `TO_CHAR(${q}, 'YYYY-MM-DD HH24:MI:SS')`;
  if (/^TIMESTAMP/i.test(c.type)) return `TO_CHAR(${q}, '${TS}${isTz(c) ? " TZH:TZM" : ""}')`;
  if (/^INTERVAL/i.test(c.type)) return `TO_CHAR(${q})`;
  return q;
}

export const oracleDialect: Dialect = {
  quote,
  params: () => new Params((n) => `:${n}`),
  bind: (p, col, v) => {
    if (col.category === "number") {
      // Number literals do not depend on the session's decimal separator; the value is validated above.
      return checkNumber(col, v).replace(/^\+/, "");
    }
    if (/^DATE$/i.test(col.type)) {
      const d = checkDate(col, v).replace(/\.\d+$/, "");
      return `TO_DATE(${p.add(d.length === 10 ? d + " 00:00:00" : d.length === 16 ? d + ":00" : d)}, 'YYYY-MM-DD HH24:MI:SS')`;
    }
    if (/^TIMESTAMP/i.test(col.type)) {
      const m = /^(.*?)(?: ([+-]\d{2}:\d{2}))?$/.exec(v.trim())!;
      const d = checkDate(col, m[1]);
      const full = d.length === 10 ? d + " 00:00:00" : d.length === 16 ? d + ":00" : d;
      if (isTz(col) && m[2]) return `TO_TIMESTAMP_TZ(${p.add(`${full} ${m[2]}`)}, '${TS} TZH:TZM')`;
      return `TO_TIMESTAMP(${p.add(full)}, '${TS}')`;
    }
    if (/^INTERVAL YEAR/i.test(col.type)) return `TO_YMINTERVAL(${p.add(v)})`;
    if (/^INTERVAL DAY/i.test(col.type)) return `TO_DSINTERVAL(${p.add(v)})`;
    return p.add(v);
  },
  asText: (c) => {
    const e = selectExpr(c);
    return `LOWER(${c.category === "number" ? `TO_CHAR(${e})` : e})`;
  },
  like: (p, text, pattern) => `${text} LIKE LOWER(${p.add(pattern)}) ESCAPE '\\'`,
};

export class OracleDriver implements DbDriver {
  private pool: Promise<oracledb.Pool> | null = null;
  constructor(private c: ConnectionParams) {}

  private getPool() {
    const { host, port, database, oracleMode, username, password } = this.c;
    const target = oracleMode === "sid" ? `(CONNECT_DATA=(SID=${database}))` : `(CONNECT_DATA=(SERVICE_NAME=${database}))`;
    if (/[()=\s]/.test(host + database)) throw new DriverError("Host and service name cannot contain spaces, brackets or '='.");
    this.pool ??= oracledb.createPool({
      user: username, password, poolMin: 0, poolMax: MAX_CONNECTIONS, poolIncrement: 1, poolTimeout: IDLE_TIMEOUT / 1000, queueTimeout: 15_000,
      connectString: `(DESCRIPTION=(CONNECT_TIMEOUT=10)(TRANSPORT_CONNECT_TIMEOUT=10)(ADDRESS=(PROTOCOL=TCP)(HOST=${host})(PORT=${port}))${target})`,
    });
    this.pool.catch(() => { this.pool = null; });
    return this.pool;
  }

  async close() { await (await this.pool)?.close(5); }

  private held = new AsyncLocalStorage<oracledb.Connection>();
  private broken = new WeakSet<oracledb.Connection>();
  private last: oracledb.Pool | null = null;

  async session<T>(fn: () => Promise<T>): Promise<T> {
    if (this.held.getStore()) return fn();
    this.last = await this.getPool();
    const c = await this.last.getConnection();
    try {
      return await this.held.run(c, fn);
    } finally {
      await c.close({ drop: this.broken.has(c) }).catch(() => {});
    }
  }
  private withConn<T>(fn: (c: oracledb.Connection) => Promise<T>, timeout = STATEMENT_TIMEOUT, dropAfter = false): Promise<T> {
    return this.session(async () => {
      const c = this.held.getStore()!;
      try {
        c.callTimeout = timeout;
        return await fn(c);
      } finally {
        if (dropAfter) this.broken.add(c);
        await c.rollback().catch(() => this.broken.add(c));
      }
    });
  }
  stats() { return { open: this.last?.connectionsOpen ?? 0, idle: this.last ? this.last.connectionsOpen - this.last.connectionsInUse : 0 }; }
  async trim() {
    for (let n = this.stats().idle; n > 0 && this.stats().idle > 0; n--) await (await this.last!.getConnection()).close({ drop: true });
  }

  private q<T>(sql: string, binds: unknown[] = []) {
    return this.withConn(async (c) => {
      const r = await c.execute(sql, binds as oracledb.BindParameters, { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 0, fetchArraySize: 500, fetchTypeHandler } as oracledb.ExecuteOptions);
      return (r.rows ?? []) as T[];
    });
  }

  async listSchemas() {
    // ALL_TABLES and ALL_VIEWS only show what this account may access.
    const rows = await this.q<{ NAME: string; ME: string }>(
      `SELECT u.username AS name, CASE WHEN u.username = USER THEN 'Y' ELSE 'N' END AS me FROM all_users u
       WHERE u.username = USER OR (u.oracle_maintained = 'N' AND u.username IN (SELECT owner FROM all_tables UNION SELECT owner FROM all_views))
       ORDER BY 1`);
    return rows.map((r) => ({ name: r.NAME, isDefault: r.ME === "Y" }));
  }

  async listTables(schema: string) {
    const rows = await this.q<{ NAME: string; KIND: string; N: string | null }>(
      `SELECT table_name AS name, 'table' AS kind, num_rows AS n FROM all_tables
         WHERE owner = :1 AND nested = 'NO' AND secondary = 'N' AND table_name NOT LIKE 'BIN$%'
       UNION ALL SELECT view_name, 'view', NULL FROM all_views WHERE owner = :2 ORDER BY 1`, [schema, schema]);
    const out: TableInfo[] = rows.map((r) => ({ name: r.NAME, kind: r.KIND as "table" | "view", rows: r.N === null ? null : Number(r.N), estimated: true }));
    await fillCounts(out.filter((t) => t.kind === "table" && (t.rows === null || t.rows < EXACT_COUNT_LIMIT)), (t) => `${quote(schema)}.${quote(t)}`, (sql, n) => this.counts(sql, [], 3_000, n));
    return out;
  }

  private async counts(sql: string, binds: unknown[], ms: number, size = 1): Promise<number[] | null> {
    try {
      const rows = await this.withConn(async (c) => (await c.execute(sql, binds as oracledb.BindParameters, { outFormat: oracledb.OUT_FORMAT_ARRAY })).rows as unknown[][], ms);
      const out = new Array<number>(size).fill(0);
      for (const [i, n] of rows) out[Number(i)] = Number(n);
      return out;
    } catch (e) {
      if (/DPI-1067|NJS-123|ORA-03136|ORA-01013/.test((e as Error).message)) return null; // call timeout
      throw e;
    }
  }

  async describeTable(schema: string, table: string): Promise<TableSchema> {
    const at = [schema, table];
    const cols = await this.q<{ NAME: string; TYPE: string; LEN: string; CHARS: string; PREC: string | null; SCALE: string | null; NULLABLE: string; DEF: string | null; VIRT: string; IDENT: string; CMT: string | null }>(
        `SELECT c.column_name AS name, c.data_type AS type, c.data_length AS len, c.char_length AS chars, c.data_precision AS prec, c.data_scale AS scale,
           c.nullable AS nullable, c.data_default AS def, c.virtual_column AS virt, c.identity_column AS ident, m.comments AS cmt
         FROM all_tab_cols c LEFT JOIN all_col_comments m ON m.owner = c.owner AND m.table_name = c.table_name AND m.column_name = c.column_name
         WHERE c.owner = :1 AND c.table_name = :2 AND c.hidden_column = 'NO' ORDER BY c.column_id`, at);
    const cons = await this.q<{ NAME: string; TYPE: string; COND: string | null; COL: string | null; RS: string | null; RT: string | null; RC: string | null }>(
        `SELECT k.constraint_name AS name, k.constraint_type AS type, k.search_condition AS cond, kc.column_name AS col,
           r.owner AS rs, r.table_name AS rt, rc.column_name AS rc
         FROM all_constraints k
         LEFT JOIN all_cons_columns kc ON kc.owner = k.owner AND kc.constraint_name = k.constraint_name
         LEFT JOIN all_constraints r ON r.owner = k.r_owner AND r.constraint_name = k.r_constraint_name
         LEFT JOIN all_cons_columns rc ON rc.owner = r.owner AND rc.constraint_name = r.constraint_name AND rc.position = kc.position
         WHERE k.owner = :1 AND k.table_name = :2 AND k.constraint_type IN ('P','U','R','C') ORDER BY k.constraint_type, k.constraint_name, kc.position`, at);
    const idx = await this.q<{ NAME: string; UNIQ: string; TYPE: string; COL: string }>(
        `SELECT i.index_name AS name, i.uniqueness AS uniq, i.index_type AS type, c.column_name AS col
         FROM all_indexes i JOIN all_ind_columns c ON c.index_owner = i.owner AND c.index_name = i.index_name
         WHERE i.table_owner = :1 AND i.table_name = :2 ORDER BY i.index_name, c.column_position`, at);
    const views = await this.q("SELECT 1 AS x FROM all_views WHERE owner = :1 AND view_name = :2", at);
    if (!cols.length) throw new DriverError(`Table "${table}" does not exist in "${schema}".`);
    const columns: Column[] = cols.map((c) => {
      const type = /CHAR/.test(c.TYPE) ? `${c.TYPE}(${c.CHARS})` : c.TYPE === "RAW" ? `RAW(${c.LEN})`
        : c.TYPE === "NUMBER" && c.PREC ? `NUMBER(${c.PREC}${Number(c.SCALE) ? "," + c.SCALE : ""})` : c.TYPE;
      // Oracle's DATE has a time part.
      const category = c.TYPE === "DATE" ? "datetime" : categorize(c.TYPE);
      const virt = c.VIRT === "YES", ident = c.IDENT === "YES";
      return {
        name: c.NAME, type, category, nullable: c.NULLABLE === "Y", default: ident ? null : c.DEF?.trim() ?? null,
        auto: virt || ident, generated: virt, enumValues: null, comment: c.CMT,
      };
    });
    const by = <T extends { NAME: string }>(rows: T[]) => [...Map.groupBy(rows, (r) => r.NAME)];
    const grouped = by(cons).map(([name, rs]) => ({ name, type: rs[0].TYPE, cond: rs[0].COND, rs, cols: rs.map((r) => r.COL!) }));
    const checks = grouped.filter((g) => g.type === "C" && !/^"[^"]+" IS NOT NULL$/i.test(g.cond?.trim() ?? ""));
    applyCheckEnums(columns, checks.map((g) => g.cond ?? ""));
    const primaryKey = grouped.find((g) => g.type === "P")?.cols ?? [];
    const indexes = by(idx).map(([name, rs]) => ({ name, columns: rs.map((r) => r.COL), unique: rs[0].UNIQ === "UNIQUE", type: rs[0].TYPE }));
    const isView = views.length > 0;
    return {
      kind: isView ? "view" : "table", columns, primaryKey,
      rowKey: pickRowKey(columns, primaryKey, [...grouped.filter((g) => g.type === "U").map((g) => g.cols), ...indexes.filter((i) => i.unique && i.type === "NORMAL").map((i) => i.columns)]),
      foreignKeys: grouped.filter((g) => g.type === "R").map((g) => ({
        name: g.name, columns: g.cols, refSchema: g.rs[0].RS ?? "", refTable: g.rs[0].RT ?? "(no access)", refColumns: g.rs.map((r) => r.RC ?? "?"),
      })),
      constraints: grouped.filter((g) => g.type === "P" || g.type === "U").map((g) => ({
        name: g.name, type: g.type === "P" ? "PRIMARY KEY" : "UNIQUE", definition: `(${g.cols.join(", ")})`,
      })).concat(checks.map((g) => ({ name: g.name, type: "CHECK", definition: g.cond ?? "" }))),
      indexes,
      editBlocked: isView ? "Views are read-only here." : null,
    };
  }

  async fetchRows(schema: string, table: string, meta: TableSchema, req: RowsRequest) {
    const p = oracleDialect.params();
    const where = whereFilters(oracleDialect, p, meta.columns, req.filters);
    const order = [
      ...(req.sort ? [`t.${quote(column(meta.columns, req.sort.column).name)} ${req.sort.dir === "desc" ? "DESC" : "ASC"}`] : []),
      ...meta.rowKey.filter((k) => k !== req.sort?.column).map((k) => `t.${quote(k)}`),
    ];
    const list = meta.columns.map((c, i) => `${selectExpr(c)} AS c${i}`).join(", ");
    const sql = `SELECT ${list} FROM ${quote(schema)}.${quote(table)} t${where}` +
      (order.length ? ` ORDER BY ${order.join(", ")}` : "") +
      ` OFFSET ${req.page * req.pageSize} ROWS FETCH NEXT ${req.pageSize + 1} ROWS ONLY`;
    const rows = await this.withConn(async (c) =>
      (await c.execute(sql, p.values as oracledb.BindParameters, { outFormat: oracledb.OUT_FORMAT_ARRAY, fetchTypeHandler } as oracledb.ExecuteOptions)).rows as Cell[][]);
    return { columns: meta.columns.map((c) => c.name), rows: rows.slice(0, req.pageSize), hasMore: rows.length > req.pageSize };
  }

  countRows(schema: string, table: string, meta: TableSchema, filters: Filter[]) {
    const p = oracleDialect.params();
    const where = whereFilters(oracleDialect, p, meta.columns, filters);
    return this.counts(`SELECT 0, COUNT(*) FROM ${quote(schema)}.${quote(table)}${where}`, p.values, COUNT_TIMEOUT).then((n) => n && n[0]);
  }

  applyEdits(schema: string, table: string, meta: TableSchema, edits: Edit[]) {
    const target = `${quote(schema)}.${quote(table)}`;
    return this.withConn(async (c) => {
      await eachEdit(edits, async (e) => {
        const { sql, values } = editSql(oracleDialect, target, meta.columns, meta.rowKey, e);
        return (await c.execute(sql, values as oracledb.BindParameters, { autoCommit: false })).rowsAffected ?? 0;
      });
      await c.commit();
    });
  }

  tableAction(schema: string, action: TableAction, tables: string[], columns: string[]) {
    return actOnTables(schema, action, tables, columns, quote, (t) => this.describeTable(schema, t), (sql) => this.withConn((c) => c.execute(sql)));
  }

  runQuery(schema: string, sql: string, opts: QueryOptions): Promise<RawResult> {
    return this.withConn(async (c) => {
      await c.execute(`ALTER SESSION SET CURRENT_SCHEMA = ${quote(schema)}`);
      if (opts.readOnly) await c.execute("SET TRANSACTION READ ONLY");
      const r = await c.execute(sql, [], {
        outFormat: oracledb.OUT_FORMAT_ARRAY, maxRows: opts.maxRows + 1, fetchTypeHandler, autoCommit: !opts.readOnly,
      } as oracledb.ExecuteOptions);
      return { columns: r.metaData?.map((m) => m.name) ?? [], rows: (r.rows ?? []) as Cell[][], affected: r.metaData ? null : r.rowsAffected ?? null };
    }, STATEMENT_TIMEOUT, true);
  }
}
