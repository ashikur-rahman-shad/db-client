import type { ConnectionDetails, ConnectionInput, ConnectionParams, ConnectionSummary, DbType, Share } from "@/lib/types";
import { all, get, run, tx } from "../db";
import { HttpError } from "../errors";

export interface ConnectionRow {
  id: number; owner_id: number; name: string; description: string; type: DbType; host: string; port: number; username: string; password: string;
  database: string; oracle_mode: "service" | "sid"; ssl: "off" | "on" | "verify"; schemas: string; cache_enabled: number; hide_schema: number; version: number;
}
export const rowParams = (r: ConnectionRow): ConnectionParams => ({
  type: r.type, host: r.host, port: r.port, username: r.username, password: r.password, database: r.database, oracleMode: r.oracle_mode, ssl: r.ssl,
});
export const findConnection = (id: number) => get<ConnectionRow>("SELECT * FROM connections WHERE id=?", id);

export function details(r: ConnectionRow): ConnectionDetails {
  const { password: _hidden, ...params } = rowParams(r);
  return { ...params, id: r.id, name: r.name, description: r.description, schemas: JSON.parse(r.schemas), cacheEnabled: !!r.cache_enabled, hideSchema: !!r.hide_schema };
}

export function insertConnection(ownerId: number, c: ConnectionInput) {
  return Number(run(
    `INSERT INTO connections (owner_id,name,description,type,host,port,username,password,database,oracle_mode,ssl,schemas,cache_enabled,hide_schema) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ownerId, c.name, c.description, c.type, c.host, c.port, c.username, c.password, c.database, c.oracleMode, c.ssl, JSON.stringify(c.schemas), c.cacheEnabled ? 1 : 0, c.hideSchema ? 1 : 0).lastInsertRowid);
}
export function updateConnection(id: number, c: ConnectionInput) {
  tx(() => {
    run(`UPDATE connections SET name=?,description=?,type=?,host=?,port=?,username=?,password=?,database=?,oracle_mode=?,ssl=?,schemas=?,cache_enabled=?,hide_schema=?,version=version+1 WHERE id=?`,
      c.name, c.description, c.type, c.host, c.port, c.username, c.password, c.database, c.oracleMode, c.ssl, JSON.stringify(c.schemas), c.cacheEnabled ? 1 : 0, c.hideSchema ? 1 : 0, id);
    run("DELETE FROM metadata_cache WHERE connection_id=?", id);
  });
}
/** Changes that do not affect how we connect. Open connections and the cache stay valid. */
export function updateSettings(id: number, c: Pick<ConnectionInput, "name" | "description" | "schemas" | "cacheEnabled" | "hideSchema">) {
  run("UPDATE connections SET name=?, description=?, schemas=?, cache_enabled=?, hide_schema=? WHERE id=?",
    c.name, c.description, JSON.stringify(c.schemas), c.cacheEnabled ? 1 : 0, c.hideSchema ? 1 : 0, id);
  if (!c.cacheEnabled) run("DELETE FROM metadata_cache WHERE connection_id=?", id);
}
export const renameConnection = (id: number, name: string, description?: string) =>
  run("UPDATE connections SET name=?, description=COALESCE(?, description) WHERE id=?", name, description ?? null, id);
export const deleteConnection = (id: number) => run("DELETE FROM connections WHERE id=?", id);

/** Every connection the user owns or was given, with direct and group permissions added together. */
export function accessible(userId: number, onlyId?: number): ConnectionSummary[] {
  return all<ConnectionRow & { owner_name: string; w: number | null; u: number | null }>(
    `SELECT c.*, o.name AS owner_name, s.w, s.u FROM connections c JOIN users o ON o.id = c.owner_id
     LEFT JOIN (SELECT connection_id, max(can_write) AS w, max(can_update) AS u FROM connection_shares
       WHERE user_id = ?1 OR group_id IN (SELECT group_id FROM group_members WHERE user_id = ?1) GROUP BY connection_id) s ON s.connection_id = c.id
     WHERE (c.owner_id = ?1 OR s.connection_id IS NOT NULL) AND (?2 IS NULL OR c.id = ?2) ORDER BY c.name COLLATE NOCASE`, userId, onlyId ?? null)
    .map((r) => {
      const owner = r.owner_id === userId;
      return {
        id: r.id, name: r.name, description: r.description, type: r.type, schemas: JSON.parse(r.schemas), cacheEnabled: !!r.cache_enabled, hideSchema: !!r.hide_schema, ownerName: r.owner_name,
        access: { owner, write: owner || !!r.w, update: owner || !!r.u },
      };
    });
}

export function listShares(connectionId: number): Share[] {
  return all<{ id: number; user_id: number | null; group_id: number | null; label: string; can_write: number; can_update: number }>(
    `SELECT s.id, s.user_id, s.group_id, COALESCE(u.name || ' (' || u.email || ')', g.name) AS label, s.can_write, s.can_update
     FROM connection_shares s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN groups g ON g.id = s.group_id
     WHERE s.connection_id = ? ORDER BY s.group_id IS NULL, label COLLATE NOCASE`, connectionId)
    .map((s) => ({ id: s.id, userId: s.user_id, groupId: s.group_id, label: s.label, write: !!s.can_write, update: !!s.can_update }));
}
export function saveShare(connectionId: number, target: { userId?: number; groupId?: number }, write: boolean, update: boolean) {
  const [col, id, table] = target.userId ? ["user_id", target.userId, "users"] as const : ["group_id", target.groupId!, "groups"] as const;
  if (!get(`SELECT 1 FROM ${table} WHERE id=?`, id)) throw new HttpError(404, "User or group not found.");
  run(`INSERT INTO connection_shares (connection_id, ${col}, can_write, can_update) VALUES (?,?,?,?)
       ON CONFLICT (connection_id, ${col}) DO UPDATE SET can_write = excluded.can_write, can_update = excluded.can_update`, connectionId, id, write ? 1 : 0, update ? 1 : 0);
}
export const removeShare = (connectionId: number, shareId: number) => run("DELETE FROM connection_shares WHERE id=? AND connection_id=?", shareId, connectionId);
