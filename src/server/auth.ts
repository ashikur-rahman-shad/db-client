import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import type { User } from "@/lib/types";
import { get, run } from "./db";
import { HttpError } from "./errors";

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const COOKIE = "session";
const MAX_AGE = 60 * 60 * 24 * 14;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(password, salt, 64)).toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":").map((s) => Buffer.from(s, "hex"));
  return timingSafeEqual(await scrypt(password, salt, 64), hash);
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function startSession(userId: number, secure: boolean) {
  const token = randomBytes(32).toString("base64url");
  run("DELETE FROM sessions WHERE expires_at < ?", Date.now());
  run("INSERT INTO sessions VALUES (?,?,?)", digest(token), userId, Date.now() + MAX_AGE * 1000);
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: MAX_AGE });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) run("DELETE FROM sessions WHERE token_hash=?", digest(token));
  jar.delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const u = get<{ id: number; name: string; email: string; is_admin: number }>(
    `SELECT u.id, u.name, u.email, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`, digest(token), Date.now());
  return u ? { id: u.id, name: u.name, email: u.email, isAdmin: !!u.is_admin } : null;
}

export async function requireUser() {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "Your session has ended. Log in again.");
  return u;
}

export async function requireAdmin() {
  const u = await requireUser();
  if (!u.isAdmin) throw new HttpError(403, "Only admins can do this.");
  return u;
}
