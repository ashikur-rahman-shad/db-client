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
  await p.getByLabel("Name").fill("Root"); await p.getByLabel("Email").fill("root@test.dev"); await p.getByLabel(/^Password/).fill("password1");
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
await step("folders, subfolders and connections have descriptions", async () => {
  const about = p.getByLabel("Description"), edit = async (row, text) => { await menu(row, "Edit name and description"); await about.fill(text); await dialog.getByRole("button", { name: "Save" }).click(); await dialog.waitFor({ state: "hidden" }); await row.getByText(text).waitFor(); };
  await edit(folder("Prod"), "Live systems"); await edit(folder("EU"), "Frankfurt"); await edit(conn("One"), "Orders and invoices");
  await menu(folder("Prod"), "New subfolder"); await p.getByLabel("Folder name").fill("US"); await about.fill("Virginia"); await p.getByRole("button", { name: "Create" }).click(); await folder("US").getByText("Virginia").waitFor();
  await shot("descriptions");
  await menu(conn("One"), "Edit connection"); await p.waitForURL(/edit/); assert.equal(await about.inputValue(), "Orders and invoices");
  await about.fill("Orders only"); await p.getByRole("button", { name: "Done" }).click(); await conn("One").getByText("Orders only").waitFor();
  // Requests that do not mention a description keep it; an empty one clears it.
  const id = (await call("/api/tree")).body.connections.find((c) => c.name === "One").id, now = async () => (await call("/api/tree")).body.connections.find((c) => c.id === id).description;
  await call(`/api/connections/${id}`, "PATCH", { name: "One" }); assert.equal(await now(), "Orders only");
  assert.equal((await call(`/api/connections/${id}`, "PATCH", { name: "One", description: "x".repeat(501) })).status, 400);
  await call(`/api/connections/${id}`, "PATCH", { name: "One", description: "" }); assert.equal(await now(), "");
  const us = (await call("/api/tree")).body.folders.find((f) => f.name === "US").id; await call("/api/tree/delete", "POST", { folders: [us], connections: [], contents: false }); await p.reload(); await folder("EU").waitFor();
});
await step("connection form: show password, copy, hide the schema tab", async () => {
  const id = (await call("/api/tree")).body.connections.find((c) => c.name === "Two").id, { password: _p, ...rest } = params;
  assert.equal((await call(`/api/connections/${id}`, "PUT", { ...rest, name: "Two", description: "Second", password: "s3cret/ñ" })).status, 200);
  assert.ok(!JSON.stringify((await call(`/api/connections/${id}`)).body).includes("s3cret"));
  await menu(conn("Two"), "Edit connection"); await p.waitForURL(/edit/); const pw = p.getByLabel(/^Password/);
  assert.equal(await pw.inputValue(), ""); assert.ok(!(await p.content()).includes("s3cret"));
  await p.getByRole("button", { name: "Copy credentials" }).click(); await p.getByText("Copied, including").waitFor();
  assert.equal(await clip(), "Two\nSecond\ntype: PostgreSQL\nhost: 127.0.0.1\nport: 55432\ndatabase: postgres\nuser: postgres\npassword: s3cret/ñ\nschemas: menus");
  await p.getByRole("button", { name: "Copy connection string" }).click(); await p.waitForFunction(async () => (await navigator.clipboard.readText()) === "postgresql://postgres:s3cret%2F%C3%B1@127.0.0.1:55432/postgres");
  await p.getByRole("button", { name: "Show password" }).click(); await p.getByRole("button", { name: "Hide password" }).waitFor(); assert.equal(await pw.inputValue(), "s3cret/ñ"); assert.equal(await pw.getAttribute("type"), "text");
  await p.getByRole("button", { name: "Hide schema in tabs" }).click(); await p.getByRole("button", { name: "Show schema in tabs" }).waitFor(); await shot("form");
  await p.getByText("Saved selection").waitFor(); // seeing the password does not count as changing it
  await p.getByRole("button", { name: "Done" }).click(); await conn("Two").click(); await p.getByRole("tablist", { name: "Tables and queries" }).waitFor();
  assert.equal(await p.getByRole("tablist", { name: "Schemas" }).count(), 0); await table("items").click(); await cell(1, 2).waitFor(); await shot("no-schema-row");
  await conn("One").click(); await p.getByRole("tablist", { name: "Schemas" }).waitFor();
  await p.getByRole("tab", { name: "One" }).click({ button: "right" }); await pick("Close all");
});
await step("new connection inside a folder", async () => {
  await menu(folder("EU"), "New connection here"); await p.waitForURL(/folder=\d+/);
  await p.getByLabel("Name", { exact: true }).fill("Five"); await p.getByLabel("Host").fill("127.0.0.1"); await p.getByLabel("Port").fill("55432");
  await p.getByLabel("Database", { exact: true }).fill("postgres"); await p.getByLabel("User").fill("postgres"); await p.getByLabel(/^Password/).fill("x");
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
await step("tables group by name, with levels, remembered per schema", async () => {
  await db.query("CREATE TABLE menus.abc_x (id int); CREATE TABLE menus.abc_y_1 (id int); CREATE TABLE menus.abc_y_2 (id int); CREATE TABLE menus.cde_e (id int)");
  await p.getByRole("button", { name: "Refresh tables and row counts" }).click(); await table("abc_x").waitFor();
  const group = (n) => tables.getByRole("button", { name: new RegExp(`^Group ${n},`) }), levels = tables.getByLabel("Levels");
  await tables.getByLabel("Group by name").check(); await group("abc").waitFor(); await table("cde_e").waitFor(); assert.equal(await table("abc_x").count(), 0);
  await group("abc").click(); await table("abc_x").waitFor(); await group("abc_y").click(); await table("abc_y_2").waitFor(); await shot("groups");
  await levels.fill("1"); await group("abc_y").waitFor({ state: "hidden" }); await table("abc_y_1").waitFor();
  await p.reload(); await table("abc_y_1").waitFor(); assert.equal(await levels.inputValue(), "1"); assert.equal(await group("abc_y").count(), 0);
  await levels.focus(); await p.keyboard.press("ArrowUp"); await group("abc_y").waitFor(); assert.equal(await levels.inputValue(), "2");
  await group("abc").click(); await tables.getByLabel("Search tables").fill("y_2"); await table("abc_y_2").waitFor(); await tables.getByLabel("Search tables").fill("");
  await table("abc_y_2").waitFor({ state: "hidden" }); await menu(group("abc"), "Select 3 tables"); await p.getByText("3 selected").waitFor();
  await menu(table("abc_x"), "Drop 3 tables…"); await typed.fill("drop 3 tables"); await p.keyboard.press("Enter"); await group("abc").waitFor({ state: "hidden" });
  assert.equal(await one("SELECT to_regclass('menus.abc_y_1')"), null); await tables.getByLabel("Group by name").uncheck();
});
await step("settings: defaults apply unless a schema has its own, themes stick", async () => {
  await db.query("CREATE TABLE menus.zz_1 (id int); CREATE TABLE menus.zz_2 (id int)");
  const open = () => p.getByRole("button", { name: "Settings" }).click(), close = () => p.keyboard.press("Escape").then(() => dialog.waitFor({ state: "hidden" }));
  const box = tables.getByLabel("Group by name"), reset = tables.getByRole("button", { name: "Use the defaults" }), theme = () => p.evaluate(() => document.documentElement.dataset.theme);
  await p.getByRole("button", { name: "Refresh tables and row counts" }).click(); await table("zz_1").waitFor();
  // The grouping step switched it off here, so this schema keeps "off" until it is reset.
  await open(); await dialog.getByLabel("Group tables by name").check(); await dialog.getByLabel("Levels").fill("3"); await dialog.getByLabel("Rows per page").selectOption("50"); await close();
  assert.equal(await box.isChecked(), false); await reset.click(); await box.and(p.locator(":checked")).waitFor(); assert.equal(await tables.getByLabel("Levels").inputValue(), "3"); assert.equal(await reset.count(), 0);
  await tables.getByRole("button", { name: /^Group zz,/ }).waitFor(); await tables.getByLabel("Levels").fill("1"); await reset.waitFor();
  await open(); await dialog.getByLabel("Levels").fill("2"); await close(); assert.equal(await tables.getByLabel("Levels").inputValue(), "1");
  assert.equal(await theme(), "light"); await open(); await dialog.getByLabel("Midnight").check(); await shot("settings"); assert.equal(await theme(), "midnight"); await close();
  await p.reload(); await tables.getByLabel("Levels").waitFor(); assert.equal(await theme(), "midnight"); assert.equal(await tables.getByLabel("Levels").inputValue(), "1");
  await table("items").click(); await p.getByRole("tab", { name: "data", exact: true }).click(); assert.equal(await p.getByRole("navigation", { name: "Pages" }).getByLabel("Rows per page").inputValue(), "50"); await cell(1, 2).waitFor(); await shot("midnight");
  // Another page, and one before login, use it too. Changing settings there must not touch the open tabs.
  await p.goto(`${URL}/admin`); assert.equal(await theme(), "midnight"); await open(); await dialog.getByLabel("Sepia").check(); await shot("sepia"); await dialog.getByLabel("Graphite").check(); await dialog.getByLabel("System").check(); assert.equal(await theme(), "light");
  await p.emulateMedia({ colorScheme: "dark" }); await p.waitForFunction(() => document.documentElement.dataset.theme === "dark"); await p.emulateMedia({ colorScheme: "light" });
  await dialog.getByLabel("Group tables by name").uncheck(); await close(); await p.goto(URL); await p.getByRole("tab", { name: "items", exact: true }).waitFor();
  await table("zz_2").waitFor(); await db.query("DROP TABLE menus.zz_1, menus.zz_2"); await p.getByRole("button", { name: "Refresh tables and row counts" }).click(); await table("zz_2").waitFor({ state: "hidden" });
});
await step("friendly names and hidden sidebars, remembered after a reload", async () => {
  await db.query("CREATE TABLE menus.order_items (line_total int, id int PRIMARY KEY); INSERT INTO menus.order_items VALUES (5, 1), (3, 2); CREATE TABLE menus.order_notes (id int)");
  await p.getByRole("button", { name: "Refresh tables and row counts" }).click(); await table("order_items").waitFor();
  await tables.getByLabel("Friendly names").check(); await table("order items").waitFor(); assert.equal(await table("order_items").count(), 0);
  await tables.getByLabel("Search tables").fill("order it"); await table("order items").waitFor(); assert.equal(await table("order notes").count(), 0); await tables.getByLabel("Search tables").fill("");
  await tables.getByLabel("Group by name").check(); await tables.getByRole("button", { name: /^Group order,/ }).click(); await table("order items").waitFor();
  await menu(table("order items"), "Copy name"); assert.equal(await clip(), "order_items"); await p.keyboard.press("Escape");
  await table("order items").click(); const main = p.getByRole("main"), th = p.locator("th[data-column=line_total]"); await th.getByText("line_total").waitFor();
  await main.getByRole("checkbox", { name: "Friendly names" }).check(); await th.getByText("line total").waitFor(); await main.getByRole("combobox", { name: "Sort by" }).selectOption({ label: "line total" });
  await p.locator("tr[data-row]:visible td:nth-child(2)").first().filter({ hasText: /^3$/ }).waitFor(); await shot("friendly");
  await p.getByRole("button", { name: "Hide connections" }).click(); await p.getByRole("button", { name: "Hide tables" }).click(); await tree.waitFor({ state: "hidden" }); await tables.waitFor({ state: "hidden" }); await shot("no-sidebars");
  const logo = await p.getByRole("link", { name: "DB Client" }).boundingBox(), l = await p.getByRole("button", { name: "Show connections" }).boundingBox(), r = await p.getByRole("button", { name: "Show tables" }).boundingBox();
  assert.ok(l.x > logo.x && l.x < logo.x + logo.width + 30 && r.x + r.width > 1420);
  await p.reload(); await th.getByText("line total").waitFor(); assert.equal(await tables.isVisible(), false); assert.equal(await tree.isVisible(), false);
  await p.getByRole("button", { name: "Show connections" }).click(); await p.getByRole("button", { name: "Show tables" }).click(); await tree.waitFor(); await table("order items").waitFor();
  await main.getByRole("checkbox", { name: "Friendly names" }).uncheck(); await tables.getByRole("button", { name: "Use the defaults" }).click(); await table("order_items").waitFor();
  await p.getByRole("button", { name: "Close order_items" }).click(); await db.query("DROP TABLE menus.order_items, menus.order_notes"); await p.getByRole("button", { name: "Refresh tables and row counts" }).click(); await table("order_items").waitFor({ state: "hidden" });
});
await step("preview mode reuses one tab per schema", async () => {
  await db.query("CREATE TABLE menus.p1 (id int PRIMARY KEY, n text); INSERT INTO menus.p1 VALUES (1, 'x'); CREATE TABLE menus.p2 (id int PRIMARY KEY, n text); INSERT INTO menus.p2 VALUES (1, 'y'); CREATE TABLE menus.p3 (id int); CREATE TABLE menus.p4 (id int)");
  await p.getByRole("button", { name: "Refresh tables and row counts" }).click(); await table("p1").waitFor();
  const strip = p.getByRole("tablist", { name: "Tables and queries" }), names = () => strip.getByRole("tab").allInnerTexts(), mode = p.getByRole("button", { name: "Preview mode" });
  const has = async (...want) => { for (let i = 0; i < 40; i++) { if (JSON.stringify((await names()).slice(-want.length)) === JSON.stringify(want) && (await names()).length === base + want.length) return; await p.waitForTimeout(50); } assert.deepEqual(await names(), want); };
  const base = (await names()).length;
  await mode.click(); await table("p1").click(); await has("p1"); await table("p2").click(); await has("p2"); assert.equal(await strip.getByText("p2").evaluate((e) => getComputedStyle(e).fontStyle), "italic"); await shot("preview");
  await p.getByRole("tab", { name: "schema", exact: true }).click(); await table("p1").click(); await has("p1"); await p.getByRole("heading", { name: /^Columns/ }).waitFor(); await p.getByRole("tab", { name: "data", exact: true }).click();
  await table("items").click(); await has("p1"); // already open in its own tab
  await table("p1").dblclick(); await table("p2").click(); await has("p1", "p2"); // double click keeps it
  await p.locator("tr[data-row]:visible td").nth(2).dblclick(); await p.locator("tbody textarea:visible, tbody input[type=text]:visible").first().fill("z"); await p.keyboard.press("Enter"); await p.getByText("1 changed").waitFor();
  await p.getByRole("button", { name: "Commit" }).click(); await p.getByText("1 changed").waitFor({ state: "hidden" });
  await table("p3").click(); await has("p1", "p2", "p3"); // an edited one stays
  await p.reload(); await has("p1", "p2", "p3"); await table("p4").click(); await has("p1", "p2", "p4"); // remembered
  await menu(strip.getByRole("tab", { name: "p4" }), "Keep open"); await table("p3").click(); await has("p1", "p2", "p4", "p3");
  await mode.click(); await strip.getByRole("button", { name: "Close p4" }).click(); await table("p4").click(); await has("p1", "p2", "p3", "p4"); // off: new tabs again
  for (const n of ["p1", "p2", "p3", "p4"]) await strip.getByRole("button", { name: `Close ${n}` }).click();
  await db.query("DROP TABLE menus.p1, menus.p2, menus.p3, menus.p4"); await p.getByRole("button", { name: "Refresh tables and row counts" }).click(); await table("p1").waitFor({ state: "hidden" });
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
await step("sort dropdown, in step with the column headers", async () => {
  const by = p.getByLabel("Sort by"), first = (t) => p.locator("tr[data-row] td:nth-child(2)").first().filter({ hasText: new RegExp(`^${t}$`) }).waitFor();
  const header = (dir) => p.locator(`th[data-column=qty][aria-sort=${dir}]`).waitFor();
  await by.selectOption({ label: "qty" }); await header("ascending"); await first(1);
  await p.getByRole("button", { name: "Switch to descending" }).click(); await header("descending"); await first(20); await shot("sort");
  await p.locator("th[data-column=id]").getByRole("button").click(); assert.equal(await by.locator("option:checked").innerText(), "id"); await first(1);
  const sort = await by.boundingBox(), pager = await p.getByRole("navigation", { name: "Pages" }).boundingBox(); assert.ok(sort.x + sort.width <= pager.x);
  await by.selectOption({ label: "No sort" }); await p.locator("th[data-column=id][aria-sort=none]").waitFor(); await p.getByRole("button", { name: /Switch to/ }).waitFor({ state: "hidden" });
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
  assert.equal(await as(`/api/connections/${id}/password`, "POST", {}), 404);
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
