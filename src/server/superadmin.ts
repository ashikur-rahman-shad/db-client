import { hashPassword, verifyPassword } from "./auth";
import { get, run, tx } from "./db";
import { HttpError } from "./errors";

const email = () => process.env.SUPERADMIN_EMAIL?.trim().toLowerCase() ?? "";
export const isSuperadmin = (userEmail: string) => email() !== "" && userEmail.toLowerCase() === email();

/** The superadmin is managed through the environment only. */
export function rejectSuperadmin(userId: number) {
  const u = get<{ email: string }>("SELECT email FROM users WHERE id=?", userId);
  if (u && isSuperadmin(u.email)) throw new HttpError(409, "The superadmin is set in the server's environment. Change it there and restart.");
}

/** Runs at startup: creates the superadmin, or updates it to match the environment. */
export async function syncSuperadmin() {
  const mail = email(), password = process.env.SUPERADMIN_PASSWORD ?? "";
  if (!mail && !password) return;
  if (!/^[^\s@]+@[^\s@]+$/.test(mail)) throw new Error("SUPERADMIN_EMAIL must be a valid email address.");
  if (password.length < 8 || password.length > 200) throw new Error("SUPERADMIN_PASSWORD must have 8 to 200 characters.");

  const user = get<{ id: number; password_hash: string }>("SELECT id, password_hash FROM users WHERE email=?", mail);
  const same = !!user && (await verifyPassword(password, user.password_hash));
  const hash = same ? user.password_hash : await hashPassword(password);
  tx(() => {
    run(`INSERT INTO users (name, email, password_hash, is_admin) VALUES (?,?,?,1)
         ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash, is_admin = 1`,
      process.env.SUPERADMIN_NAME?.trim() || "Superadmin", mail, hash);
    if (user && !same) run("DELETE FROM sessions WHERE user_id=?", user.id); // password changed
  });
}
