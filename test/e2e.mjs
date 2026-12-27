// Browser walkthrough. Needs test/start-dbs.sh and the app running with an EMPTY app database:
//   SUPERADMIN_EMAIL= SUPERADMIN_PASSWORD= APP_DB=/tmp/e2e.db npx next start -p 3100      then: node test/e2e.mjs [screenshot dir]
import assert from "node:assert/strict";
import pg from "pg";
import mysql from "mysql2/promise";
import { chromium } from "playwright-core";

const URL = process.env.APP_URL ?? "http://localhost:3100";
const shots = process.argv[2];
const db = new pg.Client({ host: "127.0.0.1", port: 55432, user: "postgres", database: "postgres" });
await db.connect();
await db.query(`DROP SCHEMA IF EXISTS shop CASCADE; CREATE SCHEMA shop; DROP SCHEMA IF EXISTS audit CASCADE; CREATE SCHEMA audit;
  CREATE TYPE shop.status AS ENUM ('new','paid','shipped');
  CREATE TABLE shop.customers (id serial PRIMARY KEY, email text NOT NULL UNIQUE);
  INSERT INTO shop.customers (email) SELECT 'user' || g || '@example.com' FROM generate_series(1,40) g;
  CREATE TABLE shop.orders (id serial PRIMARY KEY, customer_id int REFERENCES shop.customers(id), status shop.status NOT NULL DEFAULT 'new',
    total numeric(10,2) CHECK (total >= 0), paid boolean DEFAULT false, note text, created_at timestamp DEFAULT '2025-03-01 10:00:00');
  INSERT INTO shop.orders (customer_id, status, total, note) SELECT g % 40 + 1, (ARRAY['new','paid','shipped'])[g % 3 + 1]::shop.status, g * 1.5, CASE WHEN g % 4 = 0 THEN 'gift ' || g END FROM generate_series(1,250) g;
  CREATE INDEX orders_status ON shop.orders(status); CREATE TABLE audit.log (id int PRIMARY KEY, msg text)`);
const my = await mysql.createConnection({ host: "127.0.0.1", port: 53306, user: "root", multipleStatements: true });
await my.query("DROP DATABASE IF EXISTS crm; CREATE DATABASE crm; CREATE TABLE crm.leads (id int auto_increment primary key, name varchar(40), stage enum('cold','warm','hot')); INSERT INTO crm.leads (name, stage) VALUES ('Ada','cold'),('Lin','hot')");

const browser = await chromium.launch({ channel: "chrome" });
const errors = [], dialogs = [];
let stay = false; // dismiss dialogs instead of accepting
const newUser = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(4000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/status of (4\d\d)/.test(m.text()) && errors.push(m.text()));
  p.on("dialog", (d) => { dialogs.push(d.type()); return stay ? d.dismiss() : d.accept(); });
  return p;
};
let n = 0;
const shot = async (p, name) => { if (shots) await p.screenshot({ path: `${shots}/${String(++n).padStart(2, "0")}-${name}.png` }); };
const step = async (name, fn) => { try { await fn(); console.log("ok  ", name); } catch (e) { console.log("FAIL", name); await a.screenshot({ path: `${shots ?? "."}/fail.png` }); throw e; } };
const one = async (sql) => Object.values((await db.query(sql)).rows[0] ?? {})[0];
const call = (p, url, method = "GET", data) => p.evaluate(async ([u, m, d]) => { const r = await fetch(u, { method: m, headers: { "content-type": "application/json" }, body: d && JSON.stringify(d) }); return { status: r.status, body: await r.json() }; }, [url, method, data]);
const register = async (p, name) => {
  await p.goto(`${URL}/register`);
  await p.getByLabel("Name").fill(name); await p.getByLabel("Email").fill(`${name.toLowerCase()}@test.dev`); await p.getByLabel(/^Password/).fill("password1");
  await p.getByRole("button", { name: "Create account" }).click();
  await p.getByRole("heading", { name: "Connections" }).waitFor();
};
const connect = async (p, { type, name, port, user, database }) => {
  await p.goto(`${URL}/connections/new`);
  await p.getByLabel("Database type").selectOption(type);
  await p.getByLabel("Name", { exact: true }).fill(name); await p.getByLabel("Host").fill("127.0.0.1"); await p.getByLabel("Port").fill(port);
  if (database) await p.getByLabel("Database", { exact: true }).fill(database);
  await p.getByLabel("User").fill(user); await p.getByLabel(/^Password/).fill("unused");
};
const a = await newUser(), b = await newUser();
const cell = (p, row, col, state = "clean") => p.locator(`tr[data-row='["${row}"]'][data-state=${state}] td`).nth(col);

await step("register: first user is admin, second is not", async () => {
  await a.goto(URL); await a.waitForURL("**/register");
  await a.getByText("will be the admin").waitFor();
  await register(a, "Alice"); await register(b, "Bob");
  assert.equal(await a.getByRole("link", { name: "Admin" }).count(), 1);
  assert.equal(await b.getByRole("link", { name: "Admin" }).count(), 0);
  assert.equal((await call(b, "/api/admin")).status, 403);
});
await step("wrong port shows a clear error", async () => {
  await connect(a, { type: "postgres", name: "Shop", port: "55999", user: "postgres", database: "postgres" });
  await a.getByRole("button", { name: "Test connection" }).click();
  await a.getByText("Nothing is listening").waitFor();
});
await step("create Postgres connection: auto test, default schema, pick more", async () => {
  await a.getByLabel("Port").fill("55432");
  await a.getByLabel(/^Password/).focus();
  await a.getByLabel("Name", { exact: true }).focus(); // leaving the details runs the test
  await a.getByRole("checkbox", { name: "public" }).waitFor();
  assert.equal(await a.getByRole("checkbox", { name: "public" }).isChecked(), true);
  await a.getByRole("checkbox", { name: "public" }).uncheck();
  for (const s of ["shop", "audit"]) await a.getByRole("checkbox", { name: s, exact: true }).check();
  await shot(a, "connection-form");
  await a.getByRole("button", { name: "Done" }).click();
  await a.getByRole("button", { name: "Shop", exact: false }).first().waitFor();
});
await step("second check on save catches a schema that lost access", async () => {
  const r = await call(a, "/api/connections", "POST", { type: "postgres", name: "x", host: "127.0.0.1", port: 55432, username: "postgres", password: "", database: "postgres", schemas: ["gone"] });
  assert.equal(r.status, 422); assert.match(r.body.error, /cannot access: gone/);
});
await step("create MySQL connection", async () => {
  // This test server has no root password, so a password must be refused with the server's message.
  await connect(a, { type: "mysql", name: "CRM", port: "53306", user: "root" });
  await a.getByRole("button", { name: "Test connection" }).click();
  await a.getByText("Set SSL to On").waitFor();
  await a.getByLabel("SSL").selectOption("on"); await a.getByRole("button", { name: "Test connection" }).click();
  await a.getByText("Access denied").waitFor();
  const r = await call(a, "/api/connections", "POST", { type: "mysql", name: "CRM", host: "127.0.0.1", port: 53306, username: "root", password: "", database: "", schemas: ["crm"] });
  assert.equal(r.status, 200);
  await a.goto(URL);
});
const tree = a.getByRole("complementary", { name: "Connections" }), tables = a.getByRole("complementary", { name: "Tables" });
await step("folders: create, nest, drag in, collapse, reorder, persist", async () => {
  await tree.getByRole("button", { name: "New folder" }).click();
  await a.getByLabel("Folder name").fill("Work"); await a.getByRole("button", { name: "Create" }).click();
  await tree.getByText("Work").hover(); await tree.getByRole("button", { name: "Actions for folder Work" }).click();
  await a.getByRole("menuitem", { name: "New subfolder" }).click();
  await a.getByLabel("Folder name").fill("Staging"); await a.getByRole("button", { name: "Create" }).click();
  await tree.getByText("Staging").waitFor();
  await tree.locator("[data-tree-row^=connection]", { hasText: "Shop" }).dragTo(tree.locator("[data-tree-row^=folder]", { hasText: "Staging" }));
  await a.waitForTimeout(300); await a.reload(); await tree.getByText("Staging").waitFor();
  const t = (await call(a, "/api/tree")).body;
  const shop = t.items.find((i) => i.kind === "connection" && t.connections.find((c) => c.id === i.id).name === "Shop");
  assert.equal(shop.parentId, t.folders.find((f) => f.name === "Staging").id);
  await tree.getByText("Work").click(); await tree.getByText("Staging").waitFor({ state: "hidden" });
  await tree.getByText("Work").click(); await tree.getByText("Shop", { exact: true }).waitFor();
  await tree.getByText("CRM").hover(); await tree.getByRole("button", { name: "Actions for CRM" }).click();
  await a.getByRole("menuitem", { name: "Move up" }).click();
  await a.waitForTimeout(300);
  const after = (await call(a, "/api/tree")).body;
  assert.equal(after.items.filter((i) => i.parentId === null)[0].kind, "connection");
});
await step("one schema opens directly, several unfold", async () => {
  await tree.getByText("CRM").click(); await tables.getByRole("button", { name: "leads" }).waitFor();
  await tree.getByText("Shop", { exact: true }).click(); await tree.getByRole("button", { name: "shop", exact: true }).click();
  const orders = tables.getByRole("button", { name: /orders/ });
  await orders.waitFor(); assert.match(await orders.innerText(), /250/);
  await orders.click(); await cell(a, 1, 1).waitFor();
});
await step("folders are tab levels: folder row, then subfolder, then connections", async () => {
  const bar = (n) => a.getByRole("tablist", { name: n, exact: true }), names = async (n) => (await bar(n).getByRole("tab").allInnerTexts()).map((t) => t.split("\n").at(-1));
  assert.deepEqual(await names("Connections"), ["CRM", "Work"]); assert.deepEqual(await names("Folder Work"), ["Staging"]); assert.deepEqual(await names("Folder Staging"), ["Shop"]);
  const look = await a.evaluate(() => [...document.querySelectorAll("main [role=tablist][aria-label]:has([data-active])")].map((b) => { const t = b.querySelector("[data-active=true]"); return [getComputedStyle(b).backgroundColor, t && getComputedStyle(t).backgroundColor]; }));
  assert.equal(look.length, 5); look.forEach(([, tab], i) => assert.equal(tab, look[i + 1]?.[0] ?? "rgb(255, 255, 255)")); assert.notEqual(look[0][0], look[1][0]);
  await shot(a, "tabs");
  await bar("Connections").getByRole("tab", { name: "CRM" }).click(); await bar("Folder Work").waitFor({ state: "hidden" });
  await bar("Connections").getByRole("tab", { name: "Work" }).click(); await bar("Folder Staging").getByRole("tab", { name: "Shop", selected: true }).waitFor(); await cell(a, 1, 1).waitFor();
});
await step("filters, sort and paging", async () => {
  await a.getByLabel("Filter note").fill("gift"); await a.getByText("1–62 of 62").waitFor();
  await a.getByLabel("Filter note").fill(""); await a.getByText("1–100 of 250").waitFor();
  await a.getByLabel("total filter type").selectOption("gt"); await a.getByLabel("Filter total").fill("360"); await a.getByText("1–10 of 10").waitFor();
  await a.getByLabel("Filter total").fill(""); await a.getByText("1–100 of 250").waitFor();
  await a.getByRole("button", { name: /^total/ }).click(); await a.getByRole("button", { name: /^total/ }).click(); await cell(a, 250, 1).waitFor();
  await a.getByRole("button", { name: /^total/ }).click(); await cell(a, 1, 1).waitFor();
});
await step("staged edits: yellow, green, red, across pages", async () => {
  await cell(a, 1, 3).dblclick();
  const sel = a.locator("tbody select"); assert.deepEqual(await sel.locator("option").allInnerTexts(), ["new", "paid", "shipped"]);
  await sel.selectOption("shipped");
  await cell(a, 1, 3, "old").waitFor(); assert.equal((await cell(a, 1, 3, "new").innerText()).trim(), "shipped");
  await cell(a, 1, 6, "new").dblclick(); await a.locator("tbody textarea").fill("hello"); await a.keyboard.press("Enter");
  await cell(a, 3, 0).locator("input").click(); await cell(a, 5, 0).locator("input").click({ modifiers: ["Shift"] });
  await a.getByRole("button", { name: "Delete 3" }).click(); await cell(a, 4, 1, "deleted").waitFor();
  await a.getByRole("button", { name: "Add row" }).click();
  await a.locator("tr[data-row^=new] td").nth(4).dblclick(); await a.keyboard.type("99.5"); await a.keyboard.press("Enter");
  await shot(a, "staged-edits");
  await a.getByRole("button", { name: "Next page" }).click(); await cell(a, 101, 4).waitFor();
  await cell(a, 101, 4).dblclick(); await a.keyboard.type("7"); await a.keyboard.press("Enter");
  await a.getByText("2 changed, 1 new, 3 deleted").waitFor();
  assert.equal(await one("SELECT status FROM shop.orders WHERE id=1"), "paid");
});
await step("failed commit saves nothing and keeps the edits", async () => {
  await cell(a, 102, 4).dblclick(); await a.keyboard.type("-1"); await a.keyboard.press("Enter");
  await a.getByRole("button", { name: "Commit" }).click(); await a.getByText("Nothing was saved").waitFor();
  assert.equal(await one("SELECT count(*) FROM shop.orders"), "250");
  await cell(a, 102, 0, "old").locator("input").click(); await a.getByRole("button", { name: "Undo selected" }).click();
});
await step("commit applies everything and updates the count", async () => {
  await a.getByRole("button", { name: "Commit" }).click(); await a.getByText("of 248").waitFor();
  assert.equal(await one("SELECT status || note FROM shop.orders WHERE id=1"), "shippedhello");
  assert.equal(await one("SELECT total FROM shop.orders WHERE id=101"), "7.00");
  assert.equal(await one("SELECT count(*) FROM shop.orders WHERE id IN (3,4,5)"), "0");
  assert.match(await tables.getByRole("button", { name: /orders/ }).innerText(), /248/);
});
await step("schema view lists columns, keys, indexes", async () => {
  await a.getByRole("tab", { name: "schema", exact: true }).last().click();
  for (const t of ["orders_status", "customers.id", "PRIMARY KEY", "new, paid, shipped"]) await a.getByText(t).first().waitFor();
  await shot(a, "schema-view");
});
await step("cache: new table appears only after refresh", async () => {
  await db.query("CREATE TABLE shop.latecomer (id int)");
  await a.reload(); await tables.getByRole("button", { name: /orders/ }).waitFor();
  assert.equal(await tables.getByRole("button", { name: /latecomer/ }).count(), 0);
  await tables.getByRole("button", { name: "Refresh tables" }).click(); await tables.getByRole("button", { name: /latecomer/ }).waitFor();
});
await step("query tab: run, several results, error, DDL refresh", async () => {
  await a.getByRole("button", { name: "Query" }).click();
  await a.locator(".cm-content").click();
  await a.keyboard.insertText("select count(*) as n from orders; select * from customers; selec");
  await a.keyboard.press("ControlOrMeta+Enter");
  await a.getByText(/syntax error/).waitFor();
  await a.getByRole("tab", { name: "Result 2" }).click(); await a.getByText("user1@example.com").waitFor();
  await shot(a, "query");
  await a.locator(".cm-content").click(); await a.keyboard.press("ControlOrMeta+a"); await a.keyboard.insertText("create table made_here (id int)");
  await a.getByRole("button", { name: "Run", exact: true }).click(); await tables.getByRole("button", { name: /made_here/ }).waitFor();
  await a.waitForTimeout(100); await a.reload(); await a.locator(".cm-content", { hasText: "made_here" }).waitFor(); // draft kept
});
await step("admin: group, member; share with group read-only", async () => {
  await a.goto(`${URL}/admin`);
  await a.getByRole("button", { name: "New group" }).click(); await a.getByLabel("Group name").fill("Analysts"); await a.getByRole("button", { name: "Create group" }).click();
  await a.getByRole("heading", { name: "Analysts" }).waitFor(); await a.getByRole("checkbox", { name: /bob@test.dev/ }).click();
  await a.waitForTimeout(300); await shot(a, "admin");
  await a.goto(URL); await tree.getByText("Shop", { exact: true }).hover(); await tree.getByRole("button", { name: "Actions for Shop" }).click(); await a.getByRole("menuitem", { name: "Share" }).click();
  await a.getByLabel("User or group").selectOption({ label: "Analysts" }); await a.getByRole("button", { name: "Share", exact: true }).click();
  await a.getByText("· group").waitFor(); await shot(a, "share");
});
await step("read-only member: UI and server both refuse changes", async () => {
  await b.reload(); await b.getByText("Shop", { exact: true }).click(); await b.getByRole("button", { name: "shop", exact: true }).click(); await b.getByRole("button", { name: /orders/ }).click();
  await b.getByText("Read only").waitFor(); assert.equal(await b.getByRole("button", { name: "Add row" }).count(), 0);
  const { id } = (await call(b, "/api/tree")).body.connections[0], api = `/api/connections/${id}`;
  assert.ok(!JSON.stringify((await call(b, "/api/tree")).body).includes("127.0.0.1"));
  const edit = (type) => call(b, `${api}/tables/orders/edits`, "POST", { schema: "shop", edits: [type === "update" ? { type, original: { id: "1" }, changes: { note: "bob" } } : { type: "delete", original: { id: "1" } }] });
  const q = (sql) => call(b, `${api}/query`, "POST", { schema: "shop", sql });
  assert.equal((await edit("update")).status, 403); assert.equal((await q("delete from orders")).status, 403);
  await db.query("CREATE OR REPLACE FUNCTION shop.sneaky() RETURNS int LANGUAGE sql AS 'DELETE FROM shop.orders RETURNING 1'");
  assert.match((await q("select shop.sneaky()")).body.results[0].error, /read-only/);
  assert.equal((await q("select 1 as x")).body.results[0].rows[0][0], "1");
  for (const [u, m] of [[api, "GET"], [api, "DELETE"], [`${api}/shares`, "GET"]]) assert.equal((await call(b, u, m)).status, 404);
  assert.equal((await call(b, `${api}/tables?schema=public`)).status, 403);
  const shares = (await call(a, `${api}/shares`)).body;
  await call(a, `${api}/shares`, "PUT", { groupId: shares[0].groupId, update: true, write: false });
  assert.equal((await edit("update")).status, 200); assert.equal((await edit("delete")).status, 403); assert.equal((await q("drop table orders")).status, 403);
});
await step("admin resets password: old session and password stop working", async () => {
  await a.goto(`${URL}/admin`); await a.getByRole("row", { name: /Bob/ }).getByRole("button").click();
  await a.getByLabel("New password").fill("changed-pw"); await a.getByRole("dialog").getByRole("button", { name: "Reset password" }).click(); await a.getByText("Password reset for Bob").waitFor();
  await b.goto(URL); await b.waitForURL("**/login");
  await b.getByLabel("Email").fill("bob@test.dev"); await b.getByLabel(/^Password/).fill("password1"); await b.getByRole("button", { name: "Log in" }).click(); await b.getByText("incorrect").waitFor();
  await b.getByLabel(/^Password/).fill("changed-pw"); await b.getByRole("button", { name: "Log in" }).click(); await b.getByRole("heading", { name: "Connections" }).waitFor();
});
await step("edit connection keeps the saved password; dropped schema closes its tabs", async () => {
  await a.goto(URL); await tree.getByText("Shop", { exact: true }).hover(); await tree.getByRole("button", { name: "Actions for Shop" }).click(); await a.getByRole("menuitem", { name: "Edit connection" }).click();
  await a.getByLabel("Name", { exact: true }).fill("Shop 2"); await a.getByRole("button", { name: "Test connection" }).click();
  await a.getByRole("checkbox", { name: "shop", exact: true }).uncheck(); await a.getByRole("button", { name: "Done" }).click();
  await tree.getByText("Shop 2").waitFor(); assert.equal(await a.getByRole("tab", { name: "shop", exact: true }).count(), 0);
});

await step("rename and edit do not need a connection test", async () => {
  const t = (await call(a, "/api/tree")).body, id = t.connections.find((c) => c.name === "Shop 2").id;
  await tree.getByText("Shop 2").click({ button: "right" }); await a.getByRole("menuitem", { name: "Edit name and description" }).click(); await a.getByRole("dialog").getByLabel("Name").fill("Shop 3"); await a.getByRole("button", { name: "Save" }).click(); await tree.getByText("Shop 3").waitFor();
  let tests = 0; a.on("request", (r) => { if (r.url().endsWith("/connections/test")) tests++; });
  await a.goto(`${URL}/connections/${id}/edit`); await a.getByText("Saved selection").waitFor(); await a.getByLabel("Name", { exact: true }).fill("Shop 4"); await a.getByRole("button", { name: "Done" }).click(); await tree.getByText("Shop 4").waitFor(); assert.equal(tests, 0);
  await call(b, `/api/connections/${id}`, "PATCH", { name: "stolen" }).then((r) => assert.equal(r.status, 404));
});
await a.emulateMedia({ colorScheme: "dark" });
await step("MySQL table edit, dark mode", async () => {
  await tree.getByText("CRM").click(); await tables.getByRole("button", { name: /leads/ }).click();
  await cell(a, 1, 3).dblclick(); await a.locator("tbody select").selectOption("warm"); await shot(a, "mysql-dark");
  stay = true; await a.getByRole("link", { name: "Admin" }).click({ noWaitAfter: true }); await a.waitForTimeout(300); stay = false;
  assert.equal(dialogs.at(-1), "beforeunload"); await a.getByText("1 changed").waitFor();
  await a.getByRole("button", { name: "Commit" }).click(); await a.getByText("1 changed").waitFor({ state: "hidden" });
  assert.equal((await my.query("SELECT stage FROM crm.leads WHERE id=1"))[0][0].stage, "warm");
});
assert.deepEqual(errors, []);
console.log("all steps passed, no console errors");
await browser.close(); await db.end(); await my.end();
