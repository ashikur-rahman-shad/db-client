import { describe, expect, it } from "vitest";
import { literal, toCsv, toInserts, toJson } from "@/lib/sql-text";
import { moveItems } from "@/lib/tree";
import type { Column, TreeItem } from "@/lib/types";

const f = (id: number, parentId: number | null = null): TreeItem => ({ kind: "folder", id, parentId });
const c = (id: number, parentId: number | null = null): TreeItem => ({ kind: "connection", id, parentId });
const show = (l: TreeItem[]) => l.map((i) => `${i.kind[0]}${i.id}${i.parentId ? `<${i.parentId}` : ""}`).join(" ");
const col = (name: string, category: Column["category"], type = "x"): Column => ({ name, type, category, nullable: true, default: null, auto: false, generated: false, enumValues: null, comment: null });

describe("moving several items", () => {
  const items = [f(1), c(1), c(2), c(3), f(2, 1), c(4, 2)];
  it("keeps order before, after and inside", () => {
    expect(show(moveItems(items, [c(2), c(3)], c(1), "before"))).toBe("f1 c2 c3 c1 f2<1 c4<2");
    expect(show(moveItems(items, [c(1), c(2)], c(3), "after"))).toBe("f1 c3 c1 c2 f2<1 c4<2");
    expect(show(moveItems(items, [c(1), c(3)], f(1), "inside"))).toBe("f1 c2 f2<1 c4<2 c1<1 c3<1");
  });
  it("carries the contents of a moved folder and refuses loops", () => {
    expect(show(moveItems(items, [f(2, 1), c(4, 2)], null, "after"))).toBe("f1 c1 c2 c3 c4<2 f2");
    expect(moveItems(items, [f(1)], f(2, 1), "inside")).toBe(items);
  });
});

describe("copy formats", () => {
  it("escapes literals per database", () => {
    expect(literal("postgres", col("a", "text"), "it's \\")).toBe("'it''s \\'");
    expect(literal("mysql", col("a", "text"), "it's \\")).toBe("'it''s \\\\'");
    expect(literal("mysql", col("a", "number"), "1; drop")).toBe("'1; drop'");
    expect(literal("oracle", col("a", "datetime", "DATE"), "2024-01-02 03:04:05")).toContain("TO_DATE(");
  });
  it("writes INSERT, CSV and JSON", () => {
    expect(toInserts("postgres", 't"x', [col("id", "number"), col("n", "text")], [["1", null]])).toBe(`INSERT INTO "t""x" ("id", "n") VALUES (1, NULL);`);
    expect(toCsv(["a", "b"], [["x,y", null], ['"', ""]])).toBe('a,b\n"x,y",\n"""",""');
    expect(JSON.parse(toJson(["a", "b"], [["9007199254740993", "2"]], [col("a", "number"), col("b", "number")]))).toEqual([{ a: "9007199254740993", b: 2 }]);
  });
});
