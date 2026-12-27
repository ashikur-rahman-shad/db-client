import { DriverError } from "./types";
import { isFull } from "./shared";

export interface Job { user: number; /** User-written SQL and counts, which may run long. */ slow: boolean; signal?: AbortSignal }
interface Waiter extends Job { since: number; go: () => void; fail: (e: Error) => void }

const HEAL_AFTER = 15_000;
const SLOW_PER_USER = 2;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Lets a limited number of jobs use one database server at a time; the rest wait in line.
 * - Next is whoever has the fewest jobs running, then whoever came first.
 * - Slow jobs never take the last slot, so browsing keeps working, and nobody runs more than two.
 * - When the server itself is full, the limit drops for a while and the job keeps its place in line.
 */
export class Gate {
  private active = new Set<Waiter>();
  private queue: Waiter[] = [];
  private healAt = 0;
  limit: number;
  constructor(readonly max: number) { this.limit = max; }
  get running() { return this.active.size; }

  /** `fn` calls `started` once it is connected. After that it is never run again, so no statement runs twice. */
  async run<T>(job: Job, fn: (started: () => void) => Promise<T>, onFull: () => Promise<void> = async () => {}, wait = 30_000): Promise<T> {
    const since = performance.now();
    for (let delay = 200; ; delay = Math.min(delay * 2, 3_000)) {
      const seat = await this.enter(job, since, wait - (performance.now() - since));
      let begun = false;
      try {
        return await fn(() => { begun = true; });
      } catch (e) {
        if (begun || !isFull(e)) throw e;
        if (performance.now() - since + delay > wait) {
          throw new DriverError(`The database server has had no free connection for ${Math.round(wait / 1000)} seconds. Other apps are using them all. Try again later, or ask its admin to close idle connections or raise the limit.`);
        }
        this.limit = Math.max(1, Math.min(this.limit, this.active.size - 1));
        this.healAt = Date.now() + HEAL_AFTER;
      } finally {
        this.active.delete(seat);
        this.pump();
      }
      await onFull();
      await sleep(delay * (0.75 + Math.random() / 2));
    }
  }

  private enter(job: Job, since: number, wait: number): Promise<Waiter> {
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        job.signal?.removeEventListener("abort", abort);
        this.queue = this.queue.filter((w) => w !== me);
      };
      const me: Waiter = { ...job, since, go: () => { done(); this.active.add(me); resolve(me); }, fail: (e) => { done(); reject(e); } };
      const abort = () => me.fail(new DriverError("Cancelled before it started."));
      const timer = setTimeout(() => me.fail(new DriverError("This database is busy: many people are using it right now. Your request waited its turn but none came up. Try again in a moment.")), Math.max(0, wait));
      if (job.signal?.aborted) return abort();
      job.signal?.addEventListener("abort", abort);
      this.queue.push(me);
      this.pump();
    });
  }

  private pump() {
    if (this.limit < this.max && Date.now() >= this.healAt) {
      this.limit++;
      this.healAt = Date.now() + HEAL_AFTER;
    }
    while (this.active.size < this.limit) {
      const of = (user: number, slowOnly = false) => [...this.active].filter((a) => a.user === user && (!slowOnly || a.slow)).length;
      const slow = [...this.active].filter((a) => a.slow).length;
      const next = this.queue.filter((w) => !w.slow || (slow < Math.max(1, this.limit - 1) && of(w.user, true) < SLOW_PER_USER))
        .sort((a, b) => of(a.user) - of(b.user) || a.since - b.since)[0];
      if (!next) return;
      next.go();
    }
  }
}
