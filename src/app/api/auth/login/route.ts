import { hashPassword, startSession, verifyPassword } from "@/server/auth";
import { HttpError } from "@/server/errors";
import { body, route } from "@/server/http";
import { findLogin } from "@/server/repos/users";

export const POST = route(async (req) => {
  const b = await body(req);
  const pw = String(b.password ?? "").slice(0, 200);
  const user = findLogin(String(b.email ?? "").trim());
  // Hash either way, so timing does not reveal which emails exist.
  const ok = user ? await verifyPassword(pw, user.password_hash) : (await hashPassword(pw), false);
  if (!user || !ok) throw new HttpError(401, "Email or password is incorrect.");
  await startSession(user.id, req.headers.get("x-forwarded-proto") === "https" || req.nextUrl.protocol === "https:");
});
