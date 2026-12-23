import { describe, expect, it } from "vitest";
import { parseSql } from "@/server/sql";
import type { DbType } from "@/lib/types";

const needs = (sql: string, t: DbType = "postgres") => {
  const r = parseSql(sql, t).map((s) => (s.needs.write ? "w" : "") + (s.needs.update ? "u" : "") || "r");
  return r.join(",");
};

describe("splitting", () => {
  it("ignores semicolons in strings, comments and dollar quotes", () => {
    expect(parseSql("select ';' -- ;\n; select $a$;$a$ /* ; /* ; */ */; ", "postgres")).toHaveLength(2);
    expect(parseSql("select 'it''s;'; select 'a\\';b'", "mysql")).toHaveLength(2);
    expect(parseSql("select 'a\\'; select 1", "postgres")).toHaveLength(2);
    expect(parseSql("select q'[a;'b]' from dual; select 1 from dual", "oracle")).toHaveLength(2);
  });
  it("keeps PL/SQL blocks whole", () => {
    const r = parseSql("BEGIN a; b; END;\n/\nselect 1 from dual", "oracle");
    expect(r.map((s) => s.sql)).toEqual(["BEGIN a; b; END;", "select 1 from dual"]);
  });
});

describe("permissions", () => {
  it.each<[string, string, DbType?]>([
    ["select 1", "r"], ["select 'delete from x'", "r"], ["select \"update\" from t", "r"], ["select * from t for update", "r"],
    ["with a as (delete from t returning *) select * from a", "w"], ["with a as (select 1) update t set x=1", "u"],
    ["update t set a=1", "u"], ["insert into t values (1)", "w"], ["delete from t", "w"],
    ["insert into t values (1) on conflict (id) do update set a=1", "wu"],
    ["drop table t", "wu"], ["set role x", "wu"], ["explain analyze delete from t", "w"], ["select * into x from t", "wu"],
    ["with d as (delete from t returning 1) update t set a=1", "wu"], ["merge into t using s on (1=1) when matched then delete", "wu"],
    ["select 1 /*!50000 into outfile '/tmp/x' */", "wu", "mysql"], ["/* hi */ -- x\n select 1", "r"],
    ["select 1 # delete\n", "r", "mysql"], ["call p()", "wu", "mysql"], ["begin null; end;", "wu", "oracle"],
    ["select 1; delete from t", "r,w"],
  ])("%s -> %s", (sql, want, t) => expect(needs(sql, t)).toBe(want));
});

describe("typed confirmation", () => {
  const risky = (sql: string) => parseSql(sql, "postgres").map((s) => !!s.danger);
  it.each(["drop table t", "truncate t", "alter table t drop column a", "delete from t", "update t set a = 1", "with x as (delete from t returning 1) select 1", "delete from t -- where id = 1"])("asks: %s", (q) => expect(risky(q)).toEqual([true]));
  it.each(["select 1", "delete from t where id = 1", "update t set a = 1 where b", "insert into t values (1)", "select 'drop table t'", "select * from t for update", "alter table t add a int"])("does not ask: %s", (q) => expect(risky(q)).toEqual([false]));
});
