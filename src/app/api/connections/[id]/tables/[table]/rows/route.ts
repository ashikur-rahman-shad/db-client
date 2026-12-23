import { dbCall, openConnection, schemaOf } from "@/server/access";
import { body, route } from "@/server/http";
import { rememberCount, tableSchema } from "@/server/metadata";
import { readFilters, readSort } from "@/server/validate";

/** One page of rows, or with `count: true` the number of matching rows. */
export const POST = route(async (req, p) => {
  const o = await openConnection(p.id);
  const b = await body(req);
  const schema = schemaOf(o, String(b.schema));
  const { data: meta } = await tableSchema(o, schema, p.table);
  const filters = readFilters(b.filters);
  if (b.count === true) {
    const total = await dbCall(() => o.driver.countRows(schema, p.table, meta, filters));
    if (total !== null && !filters.length) rememberCount(o, schema, p.table, total);
    return { total };
  }
  const pageSize = Math.min(Math.max(Math.trunc(Number(b.pageSize)) || 100, 1), 500);
  const page = Math.min(Math.max(Math.trunc(Number(b.page)) || 0, 0), 1e9);
  return dbCall(() => o.driver.fetchRows(schema, p.table, meta, { filters, sort: readSort(b.sort), page, pageSize }));
});
