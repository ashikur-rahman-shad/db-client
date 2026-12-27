import { describe, expect, it } from "vitest";
import { literal, toCsv, toInserts, toJson } from "@/lib/sql-text";
import { connectionString, credentialsText } from "@/lib/credentials";
import { friendlyName } from "@/lib/friendly";
import { groupTables, isGroup, visibleTables, type TableNode } from "@/lib/table-groups";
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

describe("table groups", () => {
  const tree = (names: string, levels = 0) => {
    const draw = (l: TableNode[]): string => l.map((n) => (isGroup(n) ? `${n.label}[${draw(n.children)}]` : n.name)).join(" ");
    return draw(groupTables(names.split(" ").map((name) => ({ name, kind: "table", rows: 1, estimated: false })), levels));
  };
  it("groups shared prefixes and leaves single tables alone", () => {
    expect(tree("abc_x abc_y cde_e efg_h efg_i")).toBe("abc[abc_x abc_y] cde_e efg[efg_h efg_i]");
    expect(tree("abc abc_x abcd plain")).toBe("abc[abc abc_x] abcd plain");
  });
  it("nests up to the chosen level, 0 for all", () => {
    const names = "a_b_c_1 a_b_c_2 a_b_d a_e";
    expect(tree(names)).toBe("a[a_b[a_b_c[a_b_c_1 a_b_c_2] a_b_d] a_e]");
    expect(tree(names, 1)).toBe("a[a_b_c_1 a_b_c_2 a_b_d a_e]");
    expect(tree(names, 2)).toBe("a[a_b[a_b_c_1 a_b_c_2 a_b_d] a_e]");
    expect(tree(names, 3)).toBe(tree(names));
  });
  it("merges chains, ignores case, and copes with odd underscores", () => {
    expect(tree("app_user_a app_user_b")).toBe("app_user[app_user_a app_user_b]");
    expect(tree("Abc_x ABC_y")).toBe("Abc[Abc_x ABC_y]");
    expect(tree("_a _b x__1 x__2 x_ ___")).toBe("_a _b x[x__1 x__2 x_] ___");
  });
  it("lists only tables inside open groups", () => {
    const nodes = groupTables(["a_b_1", "a_b_2", "a_c", "z"].map((name) => ({ name, kind: "table", rows: 1, estimated: false })), 0);
    expect(visibleTables(nodes, () => false)).toEqual(["z"]);
    expect(visibleTables(nodes, (k) => k === "a")).toEqual(["a_c", "z"]);
  });
});

describe("copying a login", () => {
  const c = { type: "postgres" as const, host: "10.0.0.5", port: 5432, username: "me@corp", password: "p:a/s?s", database: "shop", oracleMode: "service" as const, ssl: "off" as const };
  it("writes credentials as lines, skipping empty ones", () => {
    expect(credentialsText({ ...c, name: "Shop", description: "Orders" }, ["public", "audit"])).toBe("Shop\nOrders\ntype: PostgreSQL\nhost: 10.0.0.5\nport: 5432\ndatabase: shop\nuser: me@corp\npassword: p:a/s?s\nschemas: public, audit");
    expect(credentialsText({ ...c, type: "mysql", name: "Shop", description: "", database: "", password: "", ssl: "on" }, [])).toBe("Shop\ntype: MySQL\nhost: 10.0.0.5\nport: 5432\nuser: me@corp\nssl: on");
  });
  it("builds a connection string per database", () => {
    const url = new URL(connectionString({ ...c, ssl: "verify" }));
    expect([url.protocol, decodeURIComponent(url.username), decodeURIComponent(url.password), url.host, url.pathname, url.search]).toEqual(["postgresql:", "me@corp", "p:a/s?s", "10.0.0.5:5432", "/shop", "?sslmode=verify-full"]);
    expect(connectionString({ ...c, type: "doris", host: "::1", password: "", username: "root", database: "", ssl: "on" })).toBe("mysql://root@[::1]:5432/?ssl-mode=REQUIRED");
    expect(connectionString({ ...c, type: "mariadb", username: "a", password: "b" })).toBe("mariadb://a:b@10.0.0.5:5432/shop");
    expect(connectionString({ ...c, type: "oracle", username: "scott", database: "PDB" })).toBe('scott/"p:a/s?s"@//10.0.0.5:5432/PDB');
    expect(connectionString({ ...c, type: "oracle", username: "scott", database: "ORCL", oracleMode: "sid" })).toContain("(CONNECT_DATA=(SID=ORCL))");
  });
});

describe("friendly names", () => {
  it("shows underscores as spaces", () => {
    expect(["order_items", "a__b", "plain", "___"].map(friendlyName)).toEqual(["order items", "a b", "plain", "___"]);
  });
});
