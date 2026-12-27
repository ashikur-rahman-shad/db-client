import type {
  Cell, Column, ConnectionParams, Edit, Filter, FilterOp, RowsPage, RowsRequest, SchemaInfo, TableAction, TableActionResult, TableInfo, TableSchema,
} from "@/lib/types";

export interface RawResult { columns: string[]; rows: Cell[][]; affected: number | null }
export interface QueryOptions { readOnly: boolean; maxRows: number; /** Leaves the queue if the user goes away. */ signal?: AbortSignal }

export interface DbDriver {
  /** Schemas this account can actually use. Also serves as the connection test. */
  listSchemas(): Promise<SchemaInfo[]>;
  listTables(schema: string): Promise<TableInfo[]>;
  describeTable(schema: string, table: string): Promise<TableSchema>;
  fetchRows(schema: string, table: string, meta: TableSchema, req: RowsRequest): Promise<RowsPage>;
  /** Null when counting takes too long. */
  countRows(schema: string, table: string, meta: TableSchema, filters: Filter[]): Promise<number | null>;
  applyEdits(schema: string, table: string, meta: TableSchema, edits: Edit[]): Promise<void>;
  /** Drops, empties or alters tables. Never cascades. Reports success per table. */
  tableAction(schema: string, action: TableAction, tables: string[], columns: string[]): Promise<TableActionResult[]>;
  runQuery(schema: string, sql: string, opts: QueryOptions): Promise<RawResult>;
  /** Runs `fn` with one database connection that every call inside it uses. */
  session<T>(fn: () => Promise<T>): Promise<T>;
  stats(): { open: number; idle: number };
  /** Closes idle connections. */
  trim(): Promise<void>;
  close(): Promise<void>;
}

/** A problem to show to the user as is. `index` points at the failing edit. */
export class DriverError extends Error {
  constructor(message: string, public index?: number) { super(message); }
}

export const CONNECT_TIMEOUT = 10_000;
/** Most connections this app opens to one database server, across all users. */
export const MAX_CONNECTIONS = Math.min(Math.max(Math.trunc(Number(process.env.DB_MAX_CONNECTIONS)) || 5, 1), 100);
export const IDLE_TIMEOUT = 10_000;
export const STATEMENT_TIMEOUT = 120_000;
export const COUNT_TIMEOUT = 8_000;
/** Tables estimated below this are counted exactly in the table list. */
export const EXACT_COUNT_LIMIT = 50_000;

export type { Cell, Column, ConnectionParams, Edit, Filter, FilterOp, RowsPage, RowsRequest, SchemaInfo, TableAction, TableActionResult, TableInfo, TableSchema };
