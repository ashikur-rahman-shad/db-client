// Needs: test/start-dbs.sh <dir>, then LIVE_DB=1 npm test
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ConnectionParams, DbType, Edit, TableSchema } from "@/lib/types";
import { createDriver, getDriver } from "@/server/drivers";
import type { DbDriver } from "@/server/drivers/types";

const base = (type: DbType, port: number, username: string, database: string): ConnectionParams =>
  ({ type, host: "127.0.0.1", port, username, password: "", database, oracleMode: "service", ssl: "off" });

const SETUP: Record<string, string[]> = {
  postgres: [
    "DROP SCHEMA IF EXISTS live CASCADE", "CREATE SCHEMA live", "DROP SCHEMA IF EXISTS hidden CASCADE", "CREATE SCHEMA hidden",
    "DROP ROLE IF EXISTS limited", "CREATE ROLE limited LOGIN", "CREATE TYPE live.mood AS ENUM ('happy','sad')",
    "CREATE TABLE live.parent (id int PRIMARY KEY)", "INSERT INTO live.parent VALUES (1)",
    `CREATE TABLE live.t (id bigserial PRIMARY KEY, name text NOT NULL, mood live.mood, size varchar(5) CHECK (size IN ('S','M')),
      amount numeric(30,10), at timestamptz, d date, ok boolean, j jsonb, b bytea, parent_id int REFERENCES live.parent(id), twice int GENERATED ALWAYS AS (2) STORED)`,
    `INSERT INTO live.t (id,name,mood,amount,at,ok,b,j) VALUES (9007199254740993,'100%','happy',12345678901234567890.1234567891,'2024-01-02 03:04:05.123456+00',true,'\\x01ff','{"a":1}')`,
    "INSERT INTO live.t (name, amount) SELECT 'row ' || g, g FROM generate_series(1,120) g",
    "CREATE TABLE live.nokey (a int, b text)", "INSERT INTO live.nokey VALUES (1,'x'),(1,'x'),(2,NULL)", "CREATE VIEW live.v AS SELECT id FROM live.t",
  ],
  mysql: [
    "DROP DATABASE IF EXISTS live", "CREATE DATABASE live", "CREATE TABLE live.parent (id int PRIMARY KEY)", "INSERT INTO live.parent VALUES (1)",
    `CREATE TABLE live.t (id bigint AUTO_INCREMENT PRIMARY KEY, name varchar(50) NOT NULL, mood enum('happy','sad','it''s'), size varchar(5), amount decimal(30,10),
      at datetime(6), d date, ok bit(1), j json, b varbinary(10), parent_id int, twice int GENERATED ALWAYS AS (2) STORED,
      CONSTRAINT fk FOREIGN KEY (parent_id) REFERENCES live.parent(id), CONSTRAINT sz CHECK (size IN ('S','M')))`,
    `INSERT INTO live.t (id,name,mood,amount,at,ok,b,j) VALUES (9007199254740993,'100%','happy',12345678901234567890.1234567891,'2024-01-02 03:04:05.123456',1,x'01ff','{"a": 1}')`,
    "SET SESSION cte_max_recursion_depth=500",
    "INSERT INTO live.t (id, name, amount) WITH RECURSIVE g(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM g WHERE n<120) SELECT n, CONCAT('row ', n), n FROM g",
    "CREATE TABLE live.nokey (a int, b text)", "INSERT INTO live.nokey VALUES (1,'x'),(1,'x'),(2,NULL)", "CREATE VIEW live.v AS SELECT id FROM live.t",
  ],
};
const PARAMS = { postgres: base("postgres", 55432, "postgres", "postgres"), mysql: base("mysql", 53306, "root", "") };
const BIG = "9007199254740993";

describe.runIf(process.env.LIVE_DB).each(["postgres", "mysql"] as const)("%s", (type) => {
  let d: DbDriver, meta: TableSchema;
  const q = (sql: string, readOnly = false) => d.runQuery(type === "mysql" && /DATABASE/.test(sql) ? "sys" : type === "postgres" ? "public" : "sys", sql, { readOnly, maxRows: 1000 });
  const rows = (filters: Parameters<DbDriver["countRows"]>[3] = [], page = 0, pageSize = 50) => d.fetchRows("live", "t", meta, { filters, sort: null, page, pageSize });
  const edit = (...e: Edit[]) => d.applyEdits("live", "t", meta, e);
  const val = async (id: string, c: string) => { const r = await rows([{ column: "id", op: "eq", value: id }]); return r.rows[0]?.[r.columns.indexOf(c)]; };

  beforeAll(async () => {
    d = createDriver(PARAMS[type]);
    for (const s of SETUP[type]) if (!s.startsWith("SET ")) await q(s);
    meta = await d.describeTable("live", "t");
  });
  afterAll(() => d?.close());

  it("lists schemas and tables with exact counts", async () => {
    expect((await d.listSchemas()).map((s) => s.name)).toContain("live");
    const t = await d.listTables("live");
    expect(t.find((x) => x.name === "t")).toEqual({ name: "t", kind: "table", rows: 121, estimated: false });
    expect(t.find((x) => x.name === "v")?.kind).toBe("view");
  });
  it("describes the table", () => {
    const c = (n: string) => meta.columns.find((x) => x.name === n)!;
    expect(meta.rowKey).toEqual(["id"]);
    expect(c("id").auto).toBe(true);
    expect(c("mood")).toMatchObject({ category: "enum", enumValues: type === "mysql" ? ["happy", "sad", "it's"] : ["happy", "sad"] });
    expect(c("size")).toMatchObject({ category: "enum", enumValues: ["S", "M"] });
    expect(c("twice").generated).toBe(true);
    expect(c("b").category).toBe("binary");
    expect(meta.foreignKeys[0]).toMatchObject({ columns: ["parent_id"], refSchema: "live", refTable: "parent", refColumns: ["id"] });
    expect(meta.indexes.length).toBeGreaterThan(0);
    expect(meta.constraints.some((k) => k.type === "CHECK")).toBe(true);
  });
  it("keeps full precision", async () => {
    const r = await rows([{ column: "id", op: "eq", value: BIG }]);
    const get = (n: string) => r.rows[0][r.columns.indexOf(n)];
    expect(get("id")).toBe(BIG);
    expect(get("amount")).toBe("12345678901234567890.1234567891");
    expect(get("at")).toContain("05.123456");
    expect(get("b")).toMatch(/01ff$/);
    expect(get("ok")).toBe(type === "mysql" ? "1" : "true");
  });
  it("pages and filters", async () => {
    expect(await rows()).toMatchObject({ hasMore: true });
    expect((await rows([], 2)).rows).toHaveLength(21);
    expect((await rows([{ column: "name", op: "contains", value: "100%" }])).rows).toHaveLength(1);
    expect((await rows([{ column: "name", op: "contains", value: "ROW 1" }])).rows).toHaveLength(32);
    expect(await d.countRows("live", "t", meta, [{ column: "amount", op: "gt", value: "110" }, { column: "amount", op: "lte", value: "120" }])).toBe(10);
    expect(await d.countRows("live", "t", meta, [{ column: "at", op: "gte", value: "2024-01-01" }])).toBe(1);
    expect(await d.countRows("live", "t", meta, [{ column: "mood", op: "isNull", value: "" }])).toBe(120);
    expect(await d.countRows("live", "t", meta, [{ column: "j", op: "contains", value: '"a"' }])).toBe(1);
  });
  it("commits edits together", async () => {
    await edit(
      { type: "update", original: { id: "1" }, changes: { name: "it's \\ ok", mood: "sad", d: "2024-05-06", at: "2024-05-06 07:08:09" } },
      { type: "delete", original: { id: "2" } }, { type: "insert", values: { name: "new", j: '{"x":[1]}' } });
    expect(await val("1", "name")).toBe("it's \\ ok");
    expect(await val("1", "mood")).toBe("sad");
    expect(await val("1", "d")).toBe("2024-05-06");
    expect(await val("2", "name")).toBeUndefined();
  });
  it("rolls everything back on failure and points at the edit", async () => {
    await expect(edit({ type: "update", original: { id: "3" }, changes: { name: "x" } }, { type: "update", original: { id: "999999" }, changes: { name: "x" } }))
      .rejects.toMatchObject({ index: 1, message: expect.stringMatching(/no longer exists/) });
    expect(await val("3", "name")).toBe("row 3");
    await expect(edit({ type: "insert", values: { name: "x", parent_id: "42" } })).rejects.toThrow(/foreign key/i);
  });
  it("matches whole rows without a key and refuses duplicates", async () => {
    const m = await d.describeTable("live", "nokey");
    await expect(d.applyEdits("live", "nokey", m, [{ type: "delete", original: { a: "1", b: "x" } }])).rejects.toThrow(/2 identical rows/);
    await d.applyEdits("live", "nokey", m, [{ type: "update", original: { a: "2", b: null }, changes: { b: "y" } }]);
    expect((await q("SELECT b FROM live.nokey WHERE a=2")).rows).toEqual([["y"]]);
  });
  it("limits query rows and enforces read-only in the database", async () => {
    const r = await d.runQuery("live", "SELECT * FROM t", { readOnly: false, maxRows: 10 });
    expect(r.rows).toHaveLength(11);
    await expect(d.runQuery("live", "DELETE FROM t", { readOnly: true, maxRows: 10 })).rejects.toThrow(/read.only/i);
    expect((await d.runQuery("live", "UPDATE t SET size='S' WHERE id IN (5,6)", { readOnly: false, maxRows: 10 })).affected).toBe(2);
  });
  it("truncates, drops columns, and drops related tables together", async () => {
    await q("CREATE TABLE live.a_parent (id int PRIMARY KEY, x int, y int)");
    await q("CREATE TABLE live.b_child (id int PRIMARY KEY, p int, CONSTRAINT b_fk FOREIGN KEY (p) REFERENCES live.a_parent(id))");
    await q("CREATE VIEW live.z_view AS SELECT a FROM live.nokey");
    await q("INSERT INTO live.b_child VALUES (1, NULL)");
    const act = (...a: [Parameters<DbDriver["tableAction"]>[1], string[], string[]?]) => d.tableAction("live", a[0], a[1], a[2] ?? []).catch((e) => [{ table: "*", error: (e as Error).message }]);
    expect(await act("truncate", ["b_child"])).toEqual([{ table: "b_child", error: null }]);
    expect((await q("SELECT count(*) FROM live.b_child")).rows).toEqual([["0"]]);
    expect((await act("truncate", ["z_view"]))[0].error).toMatch(/not views/);
    expect((await act("drop", ["a_parent"]))[0].error).toBeTruthy(); // still referenced, and we never cascade
    expect(await act("dropColumns", ["a_parent"], ["x", "y"])).toEqual([{ table: "a_parent", error: null }]);
    expect((await d.describeTable("live", "a_parent")).columns.map((c) => c.name)).toEqual(["id"]);
    expect((await act("drop", ["a_parent", "b_child", "z_view"])).every((r) => r.error === null)).toBe(true);
    expect((await d.listTables("live")).some((t) => /a_parent|b_child|z_view/.test(t.name))).toBe(false);
  });
  it("serves 30 users at once through few connections", async () => {
    // Postgres allows this login 2 connections, fewer than the app would like to use.
    if (type === "postgres") { await q("DROP ROLE IF EXISTS few"); await q("CREATE ROLE few LOGIN CONNECTION LIMIT 2"); await q("GRANT USAGE ON SCHEMA live TO few"); await q("GRANT SELECT ON ALL TABLES IN SCHEMA live TO few"); }
    const params = type === "postgres" ? { ...PARAMS.postgres, username: "few" } : PARAMS.mysql;
    let peak = 0;
    const watch = setInterval(() => { peak = Math.max(peak, getDriver(params, 0).stats().open); }, 2);
    const id = type === "postgres" ? "pg_backend_pid()" : "connection_id()", nap = type === "postgres" ? "pg_sleep(0.02)" : "sleep(0.02)";
    const work = Array.from({ length: 30 }, async (_, u) => {
      const mine = getDriver(params, u + 1);
      const m = await mine.describeTable("live", "t");
      const [r, n] = await Promise.all([mine.fetchRows("live", "t", m, { filters: [], sort: null, page: u % 3, pageSize: 20 }), mine.countRows("live", "t", m, [])]);
      const x = await mine.runQuery("live", `SELECT ${id}, ${nap}`, { readOnly: true, maxRows: 5 });
      return [r.rows.length, n! > 100, x.rows[0][0]];
    });
    const all = await Promise.all(work);
    clearInterval(watch);
    expect(all.every(([rows, counted]) => rows === 20 && counted)).toBe(true);
    expect(peak).toBeLessThanOrEqual(5);
    expect(new Set(all.map((x) => x[2])).size).toBeLessThanOrEqual(5); // connections are reused, not reopened
  }, 40_000);
  it("shares one pool between saved connections and resets sessions between users", async () => {
    const params = PARAMS[type], a = getDriver(params, 1), b = getDriver({ ...params }, 2);
    const run = (d: DbDriver, sql: string) => d.runQuery("live", sql, { readOnly: false, maxRows: 5 });
    const id = type === "postgres" ? "SELECT pg_backend_pid()" : "SELECT connection_id()";
    const first = (await run(a, id)).rows[0][0];
    await run(a, type === "postgres" ? "SET search_path TO hidden" : "SET @secret = 'x', SESSION sql_mode = 'NO_BACKSLASH_ESCAPES'");
    await run(a, "CREATE TEMPORARY TABLE scratch (a int)");
    expect((await run(b, id)).rows[0][0]).toBe(first);
    await expect(run(b, "SELECT * FROM scratch")).rejects.toThrow();
    if (type === "postgres") expect((await run(b, "SHOW search_path")).rows[0][0]).toBe("live, public");
    else { expect((await run(b, "SELECT @secret")).rows[0][0]).toBeNull(); expect((await run(b, "SELECT 'a\\\\b', 'é'")).rows[0]).toEqual(["a\\b", "é"]); }
  });
  it("hides schemas without access", async () => {
    if (type !== "postgres") return;
    const l = createDriver({ ...PARAMS.postgres, username: "limited" });
    expect((await l.listSchemas()).map((s) => s.name)).toEqual(["public"]);
    await l.close();
  });
});
