import type { DbType } from "./types";

export interface DbTypeInfo {
  label: string;
  short: string;
  port: number;
  schemaWord: string;
  databaseLabel: string;
  databaseRequired: boolean;
  databaseHint: string;
}

export const DB_TYPES: Record<DbType, DbTypeInfo> = {
  postgres: { label: "PostgreSQL", short: "PG", port: 5432, schemaWord: "schemas", databaseLabel: "Database", databaseRequired: true, databaseHint: "postgres" },
  mysql: { label: "MySQL", short: "MY", port: 3306, schemaWord: "databases", databaseLabel: "Default database", databaseRequired: false, databaseHint: "Optional" },
  mariadb: { label: "MariaDB", short: "MA", port: 3306, schemaWord: "databases", databaseLabel: "Default database", databaseRequired: false, databaseHint: "Optional" },
  oracle: { label: "Oracle", short: "OR", port: 1521, schemaWord: "schemas", databaseLabel: "Service name", databaseRequired: true, databaseHint: "ORCLPDB1" },
  doris: { label: "Apache Doris", short: "DO", port: 9030, schemaWord: "databases", databaseLabel: "Default database", databaseRequired: false, databaseHint: "Optional" },
};
export const DB_TYPE_KEYS = Object.keys(DB_TYPES) as DbType[];
