import type { ConnectionParams, DbType } from "@/lib/types";
import type { DbDriver } from "./types";
import { MySqlDriver } from "./mysql";
import { OracleDriver } from "./oracle";
import { PostgresDriver } from "./postgres";

const DRIVERS: Record<DbType, new (c: ConnectionParams) => DbDriver> = {
  postgres: PostgresDriver, mysql: MySqlDriver, mariadb: MySqlDriver, doris: MySqlDriver, oracle: OracleDriver,
};
export const createDriver = (c: ConnectionParams) => new DRIVERS[c.type](c);

interface Entry { version: number; driver: DbDriver; timer: NodeJS.Timeout }
const store = globalThis as unknown as { __drivers?: Map<number, Entry> };
const live = (store.__drivers ??= new Map());
const IDLE = 10 * 60_000;

export function dropDriver(id: number) {
  const e = live.get(id);
  if (!e) return;
  clearTimeout(e.timer);
  live.delete(id);
  void e.driver.close().catch(() => {});
}

export function getDriver(id: number, version: number, params: () => ConnectionParams): DbDriver {
  let e = live.get(id);
  if (e && e.version !== version) { dropDriver(id); e = undefined; }
  if (e) clearTimeout(e.timer);
  const timer = setTimeout(() => dropDriver(id), IDLE);
  timer.unref();
  const driver = e?.driver ?? createDriver(params());
  live.set(id, { version, driver, timer });
  return driver;
}
