import { describe, expect, it } from "vitest";
import type { Column } from "@/lib/types";
import { editSql, enumFromCheck, pickRowKey, whereFilters } from "@/server/drivers/shared";
import { oracleDialect as ora, selectExpr } from "@/server/drivers/oracle";

const col = (name: string, type: string, category: Column["category"], extra: Partial<Column> = {}): Column =>
  ({ name, type, category, nullable: true, default: null, auto: false, generated: false, enumValues: null, comment: null, ...extra });

describe("enumFromCheck", () => {
  it.each([
    ["CHECK ((status = ANY (ARRAY['a'::text, 'it''s'::text])))", "status", ["a", "it's"]],
    ["CHECK (((s)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])))", "s", ["a", "b"]],
    ["STATUS IN ('A', 'B')", "STATUS", ["A", "B"]],
    ["(`s` in (_utf8mb4\\'x\\',_utf8mb4\\'y\\'))", "s", ["x", "y"]],
  ])("%s", (def, column, values) => expect(enumFromCheck(def)).toEqual({ column, values }));
  it("ignores other checks", () => {
    expect(enumFromCheck("CHECK ((a > 0))")).toBeNull();
    expect(enumFromCheck("a IN ('x') OR b IN ('y')")).toBeNull();
  });
});

describe("row key", () => {
  it("skips nullable unique indexes", () => {
    const cols = [col("a", "int", "number"), col("b", "int", "number", { nullable: false })];
    expect(pickRowKey(cols, [], [["a"], ["b"]])).toEqual(["b"]);
    expect(pickRowKey(cols, [], [["a"]])).toEqual([]);
  });
});

describe("Oracle SQL", () => {
  const cols = [col("ID", "NUMBER(10)", "number"), col("AT", "DATE", "datetime"), col("TS", "TIMESTAMP(6)", "datetime"), col("N", "VARCHAR2(10)", "text"), col("Z", "TIMESTAMP(6) WITH TIME ZONE", "datetime")];
  it("updates by key with date conversion", () => {
    expect(editSql(ora, '"S"."T"', cols, ["ID"], { type: "update", original: { ID: "5" }, changes: { AT: "2024-01-02", N: null, TS: "2024-01-02T03:04" } })).toEqual({
      sql: `UPDATE "S"."T" SET "AT" = TO_DATE(:1, 'YYYY-MM-DD HH24:MI:SS'), "N" = NULL, "TS" = TO_TIMESTAMP(:2, 'YYYY-MM-DD HH24:MI:SS.FF') WHERE "ID" = 5`,
      values: ["2024-01-02 00:00:00", "2024-01-02 03:04:00"],
    });
  });
  it("binds time zones", () => {
    const p = ora.params();
    expect(ora.bind(p, cols[4], "2024-01-02 03:04:05.000000 +06:00")).toContain("TO_TIMESTAMP_TZ(:1");
    expect(p.values).toEqual(["2024-01-02 03:04:05.000000 +06:00"]);
  });
  it("filters", () => {
    const p = ora.params();
    expect(whereFilters(ora, p, cols, [{ column: "N", op: "contains", value: "5%" }, { column: "ID", op: "gte", value: "3" }]))
      .toBe(` WHERE LOWER("N") LIKE LOWER(:1) ESCAPE '\\' AND "ID" >= 3`);
    expect(p.values).toEqual(["%5\\%%"]);
  });
  it("rejects bad numbers and unknown columns", () => {
    expect(() => whereFilters(ora, ora.params(), cols, [{ column: "ID", op: "eq", value: "1 OR 1=1" }])).toThrow(/not a number/);
    expect(() => whereFilters(ora, ora.params(), cols, [{ column: 'x"', op: "eq", value: "1" }])).toThrow(/does not exist/);
  });
  it("reads dates as text", () => expect(selectExpr(cols[1])).toBe(`TO_CHAR("AT", 'YYYY-MM-DD HH24:MI:SS')`));
});
