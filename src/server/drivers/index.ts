import { createHash } from "node:crypto";
import type { ConnectionParams, DbType } from "@/lib/types";
import { Gate, type Job } from "./gate";
import { MAX_CONNECTIONS, type DbDriver, type QueryOptions } from "./types";
import { MySqlDriver } from "./mysql";
import { OracleDriver } from "./oracle";
import { PostgresDriver } from "./postgres";

const DRIVERS: Record<DbType, new (c: ConnectionParams) => DbDriver> = {
  postgres: PostgresDriver, mysql: MySqlDriver, mariadb: MySqlDriver, doris: MySqlDriver, oracle: OracleDriver,
};
export const createDriver = (c: ConnectionParams) => new DRIVERS[c.type](c);

interface Pool { server: string; driver: DbDriver; timer?: NodeJS.Timeout; busy: number; reads: Map<string, Promise<unknown>>; writes: number }
interface Shared { pools: Map<string, Pool>; gates: Map<string, Gate> }
const store = globalThis as unknown as { __dbPools?: Shared };
const { pools, gates }: Shared = (store.__dbPools ??= { pools: new Map(), gates: new Map() });
const IDLE = 5 * 60_000;

const serverOf = (c: ConnectionParams) => `${c.host.toLowerCase()}:${c.port}`;
const gateOf = (server: string) => gates.get(server) ?? gates.set(server, new Gate(MAX_CONNECTIONS)).get(server)!;
const onServer = (server: string) => [...pools.values()].filter((p) => p.server === server);
/** Gives back connections nobody is using, so another login on the same server can have them. */
const trim = async (server: string, except?: Pool) => { await Promise.all(onServer(server).filter((p) => p !== except).map((p) => p.driver.trim().catch(() => {}))); };

function rest(key: string, p: Pool) {
  clearTimeout(p.timer);
  p.timer = setTimeout(() => {
    if (p.busy) return rest(key, p);
    pools.delete(key);
    void p.driver.close().catch(() => {});
  }, IDLE);
  p.timer.unref();
}

const READS = ["listSchemas", "listTables", "describeTable", "fetchRows", "countRows"] as const;
const WRITES = ["applyEdits", "tableAction", "runQuery"] as const;
const SLOW = new Set<string>(["countRows", "listTables", "runQuery"]);

/**
 * The driver for these login details, as seen by one user.
 * Everyone with the same details shares one pool, however many saved connections there are.
 * Each call waits in the server's line, uses exactly one database connection, and identical
 * reads running at the same moment share one answer.
 */
export function getDriver(params: ConnectionParams, user: number): DbDriver {
  const key = createHash("sha256").update(JSON.stringify(params)).digest("hex");
  const server = serverOf(params);
  let p = pools.get(key);
  if (!p) pools.set(key, (p = { server, driver: createDriver(params), busy: 0, reads: new Map(), writes: 0 }));
  const pool = p, driver = p.driver;
  rest(key, pool);

  const turn = async (name: string, args: unknown[]): Promise<unknown> => {
    const slow = SLOW.has(name);
    const job: Job = { user, slow, signal: name === "runQuery" ? (args[2] as QueryOptions).signal : undefined };
    pool.busy++;
    try {
      return await gateOf(server).run(job, async (started) => {
        const open = onServer(server).reduce((n, x) => n + x.driver.stats().open, 0);
        if (!driver.stats().idle && open >= MAX_CONNECTIONS) await trim(server, pool);
        return driver.session(() => {
          started();
          return (driver[name as (typeof READS)[number]] as (...a: unknown[]) => Promise<unknown>)(...args);
        });
      }, () => trim(server), name === "runQuery" ? 60_000 : 30_000);
    } finally {
      pool.busy--;
      rest(key, pool);
    }
  };
  const read = (name: string) => (...args: unknown[]) => {
    // A finished write starts a new generation, so nobody is handed an answer from before it.
    const id = JSON.stringify([pool.writes, name, args]);
    const running = pool.reads.get(id) ?? turn(name, args).finally(() => pool.reads.delete(id));
    pool.reads.set(id, running);
    return running;
  };
  const write = (name: string) => (...args: unknown[]) => turn(name, args).finally(() => pool.writes++);
  return {
    ...Object.fromEntries(READS.map((n) => [n, read(n)])), ...Object.fromEntries(WRITES.map((n) => [n, write(n)])),
    session: (fn: () => Promise<unknown>) => fn(), stats: () => driver.stats(), trim: () => driver.trim(), close: async () => {},
  } as unknown as DbDriver;
}

/** Connects with details from the form, in line like everyone else, without keeping a pool. */
export async function tryLogin<T>(params: ConnectionParams, user: number, fn: (d: DbDriver) => Promise<T>): Promise<T> {
  const driver = createDriver(params), server = serverOf(params);
  try {
    return await gateOf(server).run({ user, slow: false }, () => driver.session(() => fn(driver)), () => trim(server));
  } finally {
    void driver.close().catch(() => {});
  }
}
