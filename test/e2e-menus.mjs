// Browser walkthrough for right-click menus, multi-select and typed confirmations.
// Same setup as e2e.mjs, on its own app database and port:  APP_URL=http://localhost:3102 node test/e2e-menus.mjs
import assert from "node:assert/strict";
import pg from "pg";
import { chromium } from "playwright-core";

const URL = process.env.APP_URL ?? "http://localhost:3102", shots = process.argv[2];
const db = new pg.Client({ host: "127.0.0.1", port: 55432, user: "postgres", database: "postgres" });
await db.connect();
await db.query(`DROP SCHEMA IF EXISTS menus CASCADE; CREATE SCHEMA menus;
  CREATE TABLE menus.items (id serial PRIMARY KEY, name text, kind text, qty int, junk int, junk2 int);
  INSERT INTO menus.items (name, kind, qty) SELECT 'item ' || g, CASE WHEN g % 2 = 0 THEN 'even' ELSE 'odd' END, g FROM generate_series(1,20) g;
  CREATE TABLE menus.t1 (id int); CREATE TABLE menus.t2 (id int); CREATE TABLE menus.t3 (id int); INSERT INTO menus.t1 VALUES (1),(2)`);
const one = async (sql) => Object.values((await db.query(sql)).rows[0] ?? {})[0];
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, permissions: ["clipboard-read", "clipboard-write"] });
const p = await ctx.newPage();
p.setDefaultTimeout(4000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && errors.push(m.text()));
const shot = (n) => shots && p.screenshot({ path: `${shots}/menu-${n}.png` });
const step = async (name, fn) => { try { await fn(); console.log("ok  ", name); } catch (e) { console.log("FAIL", name); await shot("fail"); throw e; } };
const call = (url, method = "GET", data) => p.evaluate(async ([u, m, d]) => { const r = await fetch(u, { method: m, headers: { "content-type": "application/json" }, body: d && JSON.stringify(d) }); return { status: r.status, body: await r.json() }; }, [url, method, data]);
const pick = (name) => p.getByRole("menuitem", { name, exact: true }).click();
const menu = async (target, name) => { await target.click({ button: "right" }); if (name) await pick(name); };
const clip = () => p.evaluate(() => navigator.clipboard.readText());
const mod = { modifiers: ["ControlOrMeta"] }, range = { modifiers: ["Shift"] };
const tree = p.getByRole("complementary", { name: "Connections" }), tables = p.getByRole("complementary", { name: "Tables" });
const dialog = p.getByRole("dialog"), typed = p.getByLabel("Confirmation text");
const folder = (n) => tree.locator("[data-tree-row^=folder]", { hasText: n }), conn = (n) => tree.locator("[data-tree-row^=connection]", { hasText: n });
const table = (n) => tables.getByRole("button", { name: new RegExp(`^(View )?${n}`) });
const cell = (id, i) => p.locator(`tr[data-row='["${id}"]'] td`).nth(i);
const params = { type: "postgres", host: "127.0.0.1", port: 55432, username: "postgres", password: "", database: "postgres", schemas: ["menus"] };

await step("setup", async () => {
  await p.goto(`${URL}/register`);
  await p.getByLabel("Name").fill("Root"); await p.getByLabel("Email").fill("root@test.dev"); await p.getByLabel("Password").fill("password1");
  await p.getByRole("button", { name: "Create account" }).click(); await tree.waitFor();
  for (const name of ["One", "Two", "Three", "Four"]) assert.equal((await call("/api/connections", "POST", { ...params, name })).status, 200);
  await p.reload(); await conn("Four").waitFor();
});
await step("empty area menu creates a folder; folder menu creates a subfolder", async () => {
  await tree.click({ button: "right", position: { x: 100, y: 600 } }); await pick("New folder");
  await p.getByLabel("Folder name").fill("Prod"); await p.getByRole("button", { name: "Create" }).click();
  await menu(folder("Prod")); await shot("folder"); await pick("New subfolder");
  await p.getByLabel("Folder name").fill("EU"); await p.getByRole("button", { name: "Create" }).click(); await folder("EU").waitFor();
});
await step("new connection inside a folder", async () => {
  await menu(folder("EU"), "New connection here"); await p.waitForURL(/folder=\d+/);
  await p.getByLabel("Name", { exact: true }).fill("Five"); await p.getByLabel("Host").fill("127.0.0.1"); await p.getByLabel("Port").fill("55432");
  await p.getByLabel("Database", { exact: true }).fill("postgres"); await p.getByLabel("User").fill("postgres"); await p.getByLabel("Password").fill("x");
  await p.getByRole("button", { name: "Test connection" }).click(); await p.getByRole("checkbox", { name: "menus" }).check(); await p.getByRole("button", { name: "Done" }).click();
  await conn("Five").waitFor();
  const t = (await call("/api/tree")).body, five = t.connections.find((c) => c.name === "Five").id;
  assert.equal(t.items.find((i) => i.kind === "connection" && i.id === five).parentId, t.folders.find((f) => f.name === "EU").id);
});
await step("multi-select: Ctrl/Cmd and Shift, drag together, group into a folder", async () => {
  const order = (await tree.locator("[data-tree-row^=connection]").allInnerTexts()).map((s) => s.split("\n").at(-1)).filter((n) => n !== "Five"); // Four One Three Two
  await conn(order[0]).click(mod); await conn(order[2]).click(range); await p.getByText("3 selected").waitFor();
  await p.keyboard.press("Escape"); await p.getByText("3 selected").waitFor({ state: "hidden" });
  await conn("One").click(mod); await conn("Two").click(mod);
  await conn("Two").dragTo(folder("Prod")); await p.waitForTimeout(300);
  const t = (await call("/api/tree")).body, prod = t.folders.find((f) => f.name === "Prod").id;
  assert.equal(t.items.filter((i) => i.kind === "connection" && i.parentId === prod).length, 2);
  await p.keyboard.press("Escape"); await conn("Three").click(mod); await conn("Four").click(mod);
  await menu(conn("Four"), "New folder with 2 items"); await p.getByLabel("Folder name").fill("Temp"); await p.getByRole("button", { name: "Create" }).click(); await folder("Temp").waitFor();
});
await step("delete only the folder: contents stay", async () => {
  await menu(folder("Temp"), "Delete folder…"); await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await folder("Temp").waitFor({ state: "hidden" }); await conn("Three").waitFor(); assert.equal((await call("/api/tree")).body.connections.length, 5);
});
await step("delete folder with connections needs the typed phrase", async () => {
  await menu(folder("Prod"), "Delete folder…"); await dialog.getByText("and the connections inside").click();
  const go = dialog.getByRole("button", { name: "Delete", exact: true });
  assert.equal(await go.isDisabled(), true); await typed.fill("delete"); assert.equal(await go.isDisabled(), true);
  await typed.fill("delete with connections"); await shot("delete-folder"); await go.click(); await folder("Prod").waitFor({ state: "hidden" });
  const t = (await call("/api/tree")).body; assert.deepEqual(t.connections.map((c) => c.name), ["Four", "Three"]); assert.equal(t.folders.length, 0);
});
await step("delete a connection by typing its name", async () => {
  await menu(conn("Four"), "Delete connection…"); await typed.fill("delete Four"); await p.keyboard.press("Enter"); await conn("Four").waitFor({ state: "hidden" });
});
await step("table menu: structure, query, several tables, truncate, drop", async () => {
  await conn("Three").click(); await menu(table("items"), "View structure"); await p.getByRole("heading", { name: /^Columns/ }).waitFor();
  await menu(table("t1"), "New query from table"); await p.locator(".cm-content", { hasText: 'FROM "t1"' }).waitFor();
  await table("t1").click();
  await menu(table("t1"), "Truncate…"); await typed.fill("truncate t1"); await p.keyboard.press("Enter"); await dialog.waitFor({ state: "hidden" });
  assert.equal(await one("SELECT count(*) FROM menus.t1"), "0"); assert.match(await table("t1").innerText(), /0/);
  await p.keyboard.press("Escape"); await table("t1").click(mod); await table("t2").click(mod); await menu(table("t2")); await shot("tables"); await pick("Drop 2 tables…");
  await typed.fill("drop 2 tables"); await p.keyboard.press("Enter"); await table("t2").waitFor({ state: "hidden" });
  assert.equal(await p.getByRole("tab", { name: "t1", exact: true }).count(), 0); assert.equal(await one("SELECT to_regclass('menus.t1')"), null);
});
await step("row menu: copy, filter, set NULL, duplicate, delete, undo", async () => {
  await menu(table("items"), "Open"); await p.getByRole("tab", { name: "data", exact: true }).click(); await cell(1, 2).waitFor();
  await menu(cell(1, 2), "Copy cell"); assert.equal(await clip(), "item 1");
  await p.keyboard.press("Escape"); await cell(2, 2).click(mod); await cell(4, 2).click(range);
  await menu(cell(3, 2)); await shot("rows"); await pick("Copy 3 rows as INSERT"); assert.match(await clip(), /^INSERT INTO "items" \("id", "name", "kind", "qty", "junk", "junk2"\) VALUES \(2, 'item 2', 'even', 2, NULL, NULL\);/);
  await menu(cell(3, 2), "Set name to NULL in 3 rows"); await p.getByText("3 changed").waitFor(); await menu(cell(3, 2), "Undo changes"); await p.getByText("3 changed").waitFor({ state: "hidden" });
  await menu(cell(5, 3), "Filter by this value"); await p.getByText("of 10").waitFor(); assert.equal(await p.getByLabel("Filter kind").inputValue(), "odd");
  await menu(p.locator("th[data-column=kind] button"), "Clear filter"); await p.getByText("of 20").waitFor(); await p.waitForFunction(() => document.querySelector("[aria-label='Filter kind']").value === "");
  await menu(cell(6, 2), "Duplicate row"); await menu(cell(7, 2), "Delete row"); await p.getByText("1 new, 1 deleted").waitFor();
  await p.getByRole("button", { name: "Commit" }).click(); await p.getByText("1 new, 1 deleted").waitFor({ state: "hidden" });
  assert.equal(await one("SELECT count(*) FROM menus.items WHERE name = 'item 6'"), "2"); assert.equal(await one("SELECT count(*) FROM menus.items WHERE id = 7"), "0");
});
await step("columns: select several, hide, show, drop with typing", async () => {
  const th = (n) => p.locator(`th[data-column=${n}]`), name = (n) => th(n).getByRole("button");
  await name("name").click(mod); await name("qty").click(range); await menu(name("kind"), "Hide 3 columns");
  await th("kind").waitFor({ state: "hidden" }); assert.equal((await cell(1, 1).innerText()).trim(), "1"); assert.equal((await cell(1, 2).innerText()).trim(), "NULL");
  await p.getByRole("button", { name: "Show 3 hidden" }).click(); assert.equal((await cell(1, 2).innerText()).trim(), "item 1");
  await p.keyboard.press("Escape"); await name("junk").click(mod); await name("junk2").click(mod); await menu(name("junk"), "Drop 2 columns…"); await typed.fill("drop 2 columns"); await p.keyboard.press("Enter");
  await th("junk").waitFor({ state: "hidden" }); await cell(1, 2).waitFor(); assert.equal((await cell(1, 4).innerText()).trim(), "1");
  assert.equal(await one("SELECT count(*) FROM information_schema.columns WHERE table_schema='menus' AND table_name='items'"), "4");
});
await step("query tab: risky SQL needs typing, editor and result menus", async () => {
  await p.getByRole("tab", { name: "Query 1" }).click(); const ed = p.locator(".cm-content");
  const type = async (sql) => { await ed.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.insertText(sql); await p.keyboard.press("Escape"); };
  await type("delete from items"); await menu(ed, "Run all"); await dialog.getByText("without a WHERE").waitFor(); await shot("query-confirm");
  await dialog.getByRole("button", { name: "Cancel" }).click(); assert.equal(await one("SELECT count(*) FROM menus.items"), "20");
  await type("drop table t3"); await p.getByRole("button", { name: "Run", exact: true }).click(); await typed.fill("run anyway"); await p.keyboard.press("Enter"); await table("t3").waitFor({ state: "hidden" });
  await type("select id, name from items order by id limit 3"); await p.getByRole("button", { name: "Run", exact: true }).click();
  await p.getByRole("button", { name: "Select row 1" }).click(); await p.getByRole("button", { name: "Select row 2" }).click(range);
  await menu(p.getByRole("cell", { name: "item 2", exact: true }), "Copy 2 rows as CSV"); assert.equal(await clip(), "id,name\n1,item 1\n2,item 2");
});
await step("tab menu closes others; keyboard works in menus", async () => {
  await menu(p.getByRole("tab", { name: "items", exact: true }), "Close others"); await p.getByRole("tab", { name: "Query 1" }).waitFor({ state: "hidden" });
  await p.getByRole("tab", { name: "items", exact: true }).click({ button: "right" }); await p.keyboard.press("ArrowDown"); assert.equal(await p.evaluate(() => document.activeElement.textContent), "View data");
  await p.keyboard.press("Escape"); await p.getByRole("menu").waitFor({ state: "hidden" });
});
await step("shared users cannot truncate or drop without both rights", async () => {
  const q = await browser.newContext(), b = await q.newPage(); await b.goto(`${URL}/register`);
  const as = (u, m, d) => b.evaluate(async ([u, m, d]) => { const r = await fetch(u, { method: m, headers: { "content-type": "application/json" }, body: d && JSON.stringify(d) }); return r.status; }, [u, m, d]);
  await as("/api/auth/register", "POST", { name: "Bob", email: "bob@test.dev", password: "password1" });
  const id = (await call("/api/tree")).body.connections[0].id, bob = (await call("/api/directory")).body.users[0].id;
  await call(`/api/connections/${id}/shares`, "PUT", { userId: bob, write: true, update: false });
  assert.equal(await as(`/api/connections/${id}/table-actions`, "POST", { schema: "menus", action: "drop", tables: ["items"] }), 403);
  assert.equal(await as("/api/tree/delete", "POST", { folders: [], connections: [id], contents: false }), 404);
  await q.close();
});
await step("admin: user and group menus", async () => {
  await p.goto(`${URL}/admin`); const g = async (n) => { await p.getByRole("button", { name: "New group" }).click(); await p.getByLabel("Group name").fill(n); await p.getByRole("button", { name: "Create group" }).click(); await p.getByRole("button", { name: n }).first().waitFor(); await dialog.waitFor({ state: "hidden" }); };
  await g("Red"); await g("Blue");
  await p.getByLabel("Select all users").check(); await menu(p.getByRole("row", { name: /bob@/ }), "Add to Red"); await p.getByRole("row", { name: /bob@.*Red/ }).waitFor(); await p.getByRole("row", { name: /root@.*Red/ }).waitFor();
  await p.getByRole("listitem").getByRole("button", { name: "Red" }).click(mod); await p.getByRole("listitem").getByRole("button", { name: "Blue" }).click(mod);
  await menu(p.getByRole("listitem").getByRole("button", { name: "Blue" }), "Delete 2 groups…"); await typed.fill("delete 2 groups"); await p.keyboard.press("Enter"); await p.getByText("No groups yet").waitFor();
});
assert.deepEqual(errors, []);
console.log("all steps passed, no console errors");
await browser.close(); await db.end();
