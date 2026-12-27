import { ownConnection } from "@/server/access";
import { route } from "@/server/http";

/** The saved password, for its owner only and only when they ask to see or copy it. POST, so it is never cached. */
export const POST = route(async (_req, p) => ({ password: (await ownConnection(p.id)).password }));
