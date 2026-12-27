import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')));
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS group_members (
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id));
CREATE TABLE IF NOT EXISTS connections (
  id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, type TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL,
  username TEXT NOT NULL, password TEXT NOT NULL, database TEXT NOT NULL DEFAULT '',
  oracle_mode TEXT NOT NULL DEFAULT 'service', ssl TEXT NOT NULL DEFAULT 'off',
  schemas TEXT NOT NULL, cache_enabled INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '', hide_schema INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS connection_shares (
  id INTEGER PRIMARY KEY, connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  can_write INTEGER NOT NULL DEFAULT 0, can_update INTEGER NOT NULL DEFAULT 0,
  CHECK ((user_id IS NULL) <> (group_id IS NULL)),
  UNIQUE (connection_id, user_id), UNIQUE (connection_id, group_id));
CREATE TABLE IF NOT EXISTS folders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS placements (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, connection_id));
CREATE TABLE IF NOT EXISTS metadata_cache (
  connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  schema_name TEXT NOT NULL, table_name TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL, fetched_at INTEGER NOT NULL,
  PRIMARY KEY (connection_id, schema_name, table_name));
`;

/** Columns added after the first release, for databases created before them. */
const ADDED = [["connections", "description", "TEXT NOT NULL DEFAULT ''"], ["folders", "description", "TEXT NOT NULL DEFAULT ''"],
  ["connections", "hide_schema", "INTEGER NOT NULL DEFAULT 0"]];

function upgrade(d: DatabaseSync) {
  d.exec("BEGIN IMMEDIATE"); // two processes may start at once
  try {
    for (const [table, column, type] of ADDED) {
      if (!d.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name=?").get(table, column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
    d.exec("COMMIT");
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

const store = globalThis as unknown as { __appDb?: DatabaseSync; __appDbSchema?: string };
const CURRENT = SCHEMA + JSON.stringify(ADDED);

export function db(): DatabaseSync {
  if (!store.__appDb) {
    const file = process.env.APP_DB ?? path.join(process.cwd(), "data", "app.db");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const d = new DatabaseSync(file);
    fs.chmodSync(file, 0o600); // holds plain-text connection passwords
    d.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
    store.__appDb = d;
  }
  // `next dev` swaps code while the connection stays open, so this also runs when the schema changed since.
  if (store.__appDbSchema !== CURRENT) {
    store.__appDb.exec(SCHEMA);
    upgrade(store.__appDb);
    store.__appDbSchema = CURRENT;
  }
  return store.__appDb;
}

export const all = <T>(sql: string, ...p: SQLInputValue[]) => db().prepare(sql).all(...p) as T[];
export const get = <T>(sql: string, ...p: SQLInputValue[]) => db().prepare(sql).get(...p) as T | undefined;
export const run = (sql: string, ...p: SQLInputValue[]) => db().prepare(sql).run(...p);

export function tx<T>(fn: () => T): T {
  db().exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db().exec("COMMIT");
    return r;
  } catch (e) {
    db().exec("ROLLBACK");
    throw e;
  }
}
