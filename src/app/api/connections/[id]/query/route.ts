import type { QueryResult } from "@/lib/types";
import { dbMessage, openConnection, schemaOf } from "@/server/access";
import { HttpError } from "@/server/errors";
import { body, route } from "@/server/http";
import { clearMetadata } from "@/server/metadata";
import { parseSql } from "@/server/sql";

const MAX_ROWS = 1000;

/** Runs the statements in order and stops at the first error. */
export const POST = route(async (req, p) => {
  const o = await openConnection(p.id);
  const b = await body(req);
  const schema = schemaOf(o, String(b.schema));
  const statements = parseSql(String(b.sql ?? ""), o.row.type);
  if (!statements.length) throw new HttpError(400, "There is no statement to run.");
  const { write, update } = o.summary.access;
  for (const s of statements) {
    const missing = [s.needs.write && !write && "write", s.needs.update && !update && "update"].filter(Boolean);
    if (missing.length) throw new HttpError(403, `You need ${missing.join(" and ")} permission to run: ${s.sql.slice(0, 80)}`);
  }
  const dangers = statements.filter((s) => s.danger).map((s) => ({ reason: s.danger, sql: s.sql.slice(0, 200) }));
  if (dangers.length && b.confirmed !== true) throw new HttpError(409, "These statements need confirmation.", { dangers });
  const results: QueryResult[] = [];
  for (const [i, s] of statements.entries()) {
    const start = performance.now();
    const base = { sql: s.sql, columns: [], rows: [], truncated: false, affected: null, error: null };
    // Without full rights, reads also run in a read-only transaction: the database is the real guard.
    const readOnly = !(write && update) && !s.needs.write && !s.needs.update;
    try {
      // Closing the page while waiting in line cancels. Once a script has started, it finishes.
      const r = await o.driver.runQuery(schema, s.sql, { readOnly, maxRows: MAX_ROWS, signal: i === 0 ? req.signal : undefined });
      results.push({ ...base, ...r, rows: r.rows.slice(0, MAX_ROWS), truncated: r.rows.length > MAX_ROWS, ms: Math.round(performance.now() - start) });
      if (s.ddl) clearMetadata(o.row.id);
    } catch (e) {
      results.push({ ...base, error: dbMessage(e), ms: Math.round(performance.now() - start) });
      break;
    }
  }
  return { results, metadataChanged: statements.some((s) => s.ddl) };
});
