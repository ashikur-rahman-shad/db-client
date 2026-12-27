import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { get } from "@/server/db";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "db-client-"));
afterAll(() => fs.rmSync(dir, { recursive: true }));

it("adds new columns to an app database made by an older version, keeping its data", () => {
  const file = process.env.APP_DB = path.join(dir, "old.db");
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE folders (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, parent_id INTEGER, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE connections (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO folders (user_id, name) VALUES (1, 'Prod'); INSERT INTO connections (name) VALUES ('Shop')`);
  old.close();
  expect({ ...get<object>("SELECT name, description FROM folders") }).toEqual({ name: "Prod", description: "" });
  expect({ ...get<object>("SELECT name, description FROM connections") }).toEqual({ name: "Shop", description: "" });
});

it("upgrades a connection that was already open when the code changed, as in next dev", () => {
  const d = new DatabaseSync(path.join(dir, "open.db"));
  d.exec("CREATE TABLE folders (id INTEGER PRIMARY KEY, user_id INTEGER, parent_id INTEGER, name TEXT, position INTEGER); INSERT INTO folders (name) VALUES ('Prod')");
  Object.assign(globalThis, { __appDb: d, __appDbSchema: "older" });
  expect({ ...get<object>("SELECT name, description FROM folders") }).toEqual({ name: "Prod", description: "" });
});
