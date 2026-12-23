import type { Cell, Column, DbType } from "./types";

const my = (t: DbType) => t === "mysql" || t === "mariadb" || t === "doris";
export const quoteName = (type: DbType, n: string) => (my(type) ? `\`${n.replace(/`/g, "``")}\`` : `"${n.replace(/"/g, '""')}"`);
export const selectSql = (type: DbType, table: string) =>
  `SELECT *\nFROM ${quoteName(type, table)}\n${type === "oracle" ? "FETCH FIRST 100 ROWS ONLY" : "LIMIT 100"}`;

export function literal(type: DbType, c: Column, v: Cell): string {
  if (v === null) return "NULL";
  if (c.category === "number" && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(v)) return v;
  if (c.category === "boolean" && /^(true|false|0|1)$/i.test(v)) return v;
  if (c.category === "binary" && v.startsWith("0x") && my(type)) return v === "0x" ? "''" : v;
  const text = `'${(my(type) ? v.replace(/\\/g, "\\\\") : v).replace(/'/g, "''")}'`;
  if (type === "oracle") {
    if (c.category === "binary") return `HEXTORAW('${v.replace(/^0x/, "")}')`;
    if (/^DATE$/i.test(c.type)) return `TO_DATE(${text}, 'YYYY-MM-DD HH24:MI:SS')`;
    if (/^TIMESTAMP/i.test(c.type)) return / [+-]\d\d:\d\d$/.test(v) ? `TO_TIMESTAMP_TZ(${text}, 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM')` : `TO_TIMESTAMP(${text}, 'YYYY-MM-DD HH24:MI:SS.FF')`;
  }
  return text;
}

const csvCell = (v: Cell) => (v === null ? "" : /[",\r\n]/.test(v) || v === "" ? `"${v.replace(/"/g, '""')}"` : v);
export const toCsv = (names: string[], rows: Cell[][]) => [names, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");

/** Numbers stay text when a JSON number would lose digits. */
export const toJson = (names: string[], rows: Cell[][], columns?: Column[]) => JSON.stringify(rows.map((r) => Object.fromEntries(names.map((n, i) => {
  const v = r[i], cat = columns?.[i]?.category;
  return [n, v === null ? null : cat === "number" && String(Number(v)) === v ? Number(v) : cat === "boolean" && /^(true|false)$/.test(v) ? v === "true" : v];
}))), null, 2);

export function toInserts(type: DbType, table: string, columns: Column[], rows: Cell[][]) {
  const use = columns.map((c, i) => ({ c, i })).filter(({ c }) => !c.generated);
  const head = `INSERT INTO ${quoteName(type, table)} (${use.map(({ c }) => quoteName(type, c.name)).join(", ")}) VALUES `;
  return rows.map((r) => `${head}(${use.map(({ c, i }) => literal(type, c, r[i])).join(", ")});`).join("\n");
}
