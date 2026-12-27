import { DB_TYPES } from "./db-types";
import type { ConnectionParams } from "./types";

type Login = Omit<ConnectionParams, "port"> & { port: string | number };
const databaseWord = (c: Login) => (c.type !== "oracle" ? "database" : c.oracleMode === "sid" ? "SID" : "service name");

/** Name, description, then one "key: value" per line. Empty lines are left out. */
export function credentialsText(c: Login & { name: string; description: string }, schemas: string[]) {
  const pairs: [string, string][] = [
    ["type", DB_TYPES[c.type].label], ["host", c.host], ["port", String(c.port)], [databaseWord(c), c.database], ["user", c.username], ["password", c.password],
    ["ssl", { off: "", on: "on", verify: "on, verify certificate" }[c.ssl]], [DB_TYPES[c.type].schemaWord, schemas.join(", ")],
  ];
  return [c.name.trim(), c.description.trim(), ...pairs.map(([k, v]) => v && `${k}: ${v}`)].filter(Boolean).join("\n");
}

/** A URL for most databases. Oracle has none, so it gets what SQL*Plus and similar tools accept. */
export function connectionString(c: Login) {
  const host = c.host.includes(":") && !c.host.startsWith("[") ? `[${c.host}]` : c.host;
  if (c.type === "oracle") {
    const login = `${c.username}/"${c.password}"`;
    return c.oracleMode === "sid" ? `${login}@(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${c.host})(PORT=${c.port}))(CONNECT_DATA=(SID=${c.database})))`
      : `${login}@//${host}:${c.port}/${c.database}`;
  }
  const e = encodeURIComponent;
  const scheme = c.type === "postgres" ? "postgresql" : c.type === "mariadb" ? "mariadb" : "mysql"; // Doris speaks MySQL
  const ssl = c.ssl === "off" ? "" : c.type === "postgres" ? `?sslmode=${c.ssl === "verify" ? "verify-full" : "require"}` : `?ssl-mode=${c.ssl === "verify" ? "VERIFY_IDENTITY" : "REQUIRED"}`;
  return `${scheme}://${e(c.username)}${c.password ? `:${e(c.password)}` : ""}@${host}:${c.port}/${e(c.database)}${ssl}`;
}
