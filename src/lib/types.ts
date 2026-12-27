export type DbType = "postgres" | "mysql" | "mariadb" | "oracle" | "doris";

export const MAX_DESCRIPTION = 500;

export interface User { id: number; name: string; email: string; isAdmin: boolean }
export interface AdminUser extends User { isSuperadmin: boolean; createdAt: string; groupIds: number[] }
export interface Group { id: number; name: string; memberIds: number[] }

export interface Access { owner: boolean; write: boolean; update: boolean }

export interface ConnectionSummary {
  id: number;
  name: string;
  description: string;
  type: DbType;
  schemas: string[];
  cacheEnabled: boolean;
  /** Leaves out the schema tab row. Only used when there is one schema. */
  hideSchema: boolean;
  ownerName: string;
  access: Access;
}

/** Connection parameters as typed in the form. */
export interface ConnectionParams {
  type: DbType;
  host: string;
  port: number;
  username: string;
  password: string;
  /** Postgres/MySQL database; Oracle service name or SID. */
  database: string;
  oracleMode: "service" | "sid";
  ssl: "off" | "on" | "verify";
}
export interface ConnectionInput extends ConnectionParams {
  name: string;
  description: string;
  schemas: string[];
  cacheEnabled: boolean;
  /** Leaves out the schema tab row. Only used when there is one schema. */
  hideSchema: boolean;
}
/** What the owner gets back for editing. The password is only sent when they ask for it, on its own route. */
export type ConnectionDetails = Omit<ConnectionInput, "password"> & { id: number };

export interface SchemaInfo { name: string; isDefault: boolean }

export interface Share {
  id: number;
  userId: number | null;
  groupId: number | null;
  label: string;
  write: boolean;
  update: boolean;
}

export interface Folder { id: number; name: string; description: string; parentId: number | null }
export interface TreeItem { kind: "folder" | "connection"; id: number; parentId: number | null }
export interface Tree { folders: Folder[]; items: TreeItem[]; connections: ConnectionSummary[] }

export interface TableInfo {
  name: string;
  kind: "table" | "view";
  rows: number | null;
  estimated: boolean;
}

export type Category =
  | "text" | "number" | "boolean" | "date" | "datetime" | "time" | "enum" | "json" | "binary" | "other";

export interface Column {
  name: string;
  type: string;
  category: Category;
  nullable: boolean;
  default: string | null;
  /** Filled in by the database: identity, serial, generated. */
  auto: boolean;
  /** Computed columns can never be written. */
  generated: boolean;
  enumValues: string[] | null;
  comment: string | null;
}
export interface ForeignKey {
  name: string; columns: string[]; refSchema: string; refTable: string; refColumns: string[];
}
export interface Constraint { name: string; type: string; definition: string }
export interface Index { name: string; columns: string[]; unique: boolean; type: string }

export interface TableSchema {
  kind: "table" | "view";
  columns: Column[];
  primaryKey: string[];
  /** Columns identifying a row. Empty means all comparable columns are used. */
  rowKey: string[];
  foreignKeys: ForeignKey[];
  constraints: Constraint[];
  indexes: Index[];
  /** Why existing rows cannot be changed, if they cannot. */
  editBlocked: string | null;
}

export interface Cached<T> { data: T; fetchedAt: number }

export type Cell = string | null;
export type FilterOp =
  | "contains" | "notContains" | "startsWith" | "endsWith"
  | "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "isNull" | "notNull";
export interface Filter { column: string; op: FilterOp; value: string }
export interface Sort { column: string; dir: "asc" | "desc" }

export interface RowsRequest { filters: Filter[]; sort: Sort | null; page: number; pageSize: number }
export interface RowsPage { columns: string[]; rows: Cell[][]; hasMore: boolean }

export type Values = Record<string, Cell>;
export type Edit =
  | { type: "update"; original: Values; changes: Values }
  | { type: "delete"; original: Values }
  | { type: "insert"; values: Values };

export type TableAction = "truncate" | "drop" | "dropColumns";
export interface TableActionResult { table: string; error: string | null }

export interface QueryResult {
  sql: string;
  columns: string[];
  rows: Cell[][];
  truncated: boolean;
  affected: number | null;
  ms: number;
  error: string | null;
}
