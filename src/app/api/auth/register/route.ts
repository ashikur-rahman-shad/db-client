import { hashPassword, startSession } from "@/server/auth";
import { HttpError } from "@/server/errors";
import { body, password, route, str } from "@/server/http";
import { createUser } from "@/server/repos/users";

export const POST = route(async (req) => {
  const b = await body(req);
  const name = str(b, "name", "Name", 100);
  const email = str(b, "email", "Email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  const id = createUser(name, email, await hashPassword(password(b)));
  await startSession(id, req.headers.get("x-forwarded-proto") === "https" || req.nextUrl.protocol === "https:");
});
