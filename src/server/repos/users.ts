import type { AdminUser, Group } from "@/lib/types";
import { all, get, run, tx } from "../db";
import { HttpError } from "../errors";
import { isSuperadmin } from "../superadmin";

const isUnique = (e: unknown) => /UNIQUE constraint/.test((e as Error).message);

export function createUser(name: string, email: string, hash: string): number {
  return tx(() => {
    if (get("SELECT 1 FROM users WHERE email=?", email)) throw new HttpError(409, "An account with this email already exists.");
    const first = !get("SELECT 1 FROM users LIMIT 1");
    return Number(run("INSERT INTO users (name,email,password_hash,is_admin) VALUES (?,?,?,?)", name, email, hash, first ? 1 : 0).lastInsertRowid);
  });
}
export const findLogin = (email: string) => get<{ id: number; password_hash: string }>("SELECT id, password_hash FROM users WHERE email=?", email);
export const hasUsers = () => !!get("SELECT 1 FROM users LIMIT 1");

export function listUsers(): AdminUser[] {
  const m = all<{ group_id: number; user_id: number }>("SELECT * FROM group_members");
  return all<{ id: number; name: string; email: string; is_admin: number; created_at: string }>("SELECT * FROM users ORDER BY name COLLATE NOCASE")
    .map((u) => ({ id: u.id, name: u.name, email: u.email, isAdmin: !!u.is_admin, isSuperadmin: isSuperadmin(u.email), createdAt: u.created_at, groupIds: m.filter((x) => x.user_id === u.id).map((x) => x.group_id) }));
}

export function resetPassword(userId: number, hash: string) {
  tx(() => {
    if (!run("UPDATE users SET password_hash=? WHERE id=?", hash, userId).changes) throw new HttpError(404, "User not found.");
    run("DELETE FROM sessions WHERE user_id=?", userId);
  });
}
export function setAdmin(userId: number, isAdmin: boolean) {
  tx(() => {
    if (!isAdmin && !get("SELECT 1 FROM users WHERE is_admin=1 AND id<>?", userId)) throw new HttpError(409, "There must be at least one admin.");
    if (!run("UPDATE users SET is_admin=? WHERE id=?", isAdmin ? 1 : 0, userId).changes) throw new HttpError(404, "User not found.");
  });
}

export function listGroups(): Group[] {
  const m = all<{ group_id: number; user_id: number }>("SELECT * FROM group_members");
  return all<{ id: number; name: string }>("SELECT id, name FROM groups ORDER BY name COLLATE NOCASE")
    .map((g) => ({ ...g, memberIds: m.filter((x) => x.group_id === g.id).map((x) => x.user_id) }));
}
function named<T>(fn: () => T): T {
  try { return fn(); } catch (e) {
    if (isUnique(e)) throw new HttpError(409, "A group with this name already exists.");
    throw e;
  }
}
export const createGroup = (name: string) => named(() => Number(run("INSERT INTO groups (name) VALUES (?)", name).lastInsertRowid));
export function renameGroup(id: number, name: string) {
  if (!named(() => run("UPDATE groups SET name=? WHERE id=?", name, id)).changes) throw new HttpError(404, "Group not found.");
}
export const deleteGroup = (id: number) => run("DELETE FROM groups WHERE id=?", id);
export function setMember(groupId: number, userId: number, member: boolean) {
  if (!member) return void run("DELETE FROM group_members WHERE group_id=? AND user_id=?", groupId, userId);
  if (!get("SELECT 1 FROM groups WHERE id=?", groupId) || !get("SELECT 1 FROM users WHERE id=?", userId)) throw new HttpError(404, "User or group not found.");
  run("INSERT OR IGNORE INTO group_members VALUES (?,?)", groupId, userId);
}
