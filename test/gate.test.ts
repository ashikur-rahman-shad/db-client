import { describe, expect, it } from "vitest";
import { Gate } from "@/server/drivers/gate";

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
/** A job that runs until released, logging when it starts. */
function job(gate: Gate, log: string[], name: string, user: number, slow = false, signal?: AbortSignal) {
  let end!: () => void;
  const until = new Promise<void>((r) => { end = r; });
  const done = gate.run({ user, slow, signal }, async () => { log.push(name); await until; });
  return { end, done };
}

describe("gate", () => {
  it("lets a new user in before someone who already has work running", async () => {
    const g = new Gate(2), log: string[] = [];
    const a = job(g, log, "a1", 1), b = job(g, log, "a2", 1), c = job(g, log, "a3", 1), d = job(g, log, "b1", 2);
    await tick(); expect(log).toEqual(["a1", "a2"]);
    a.end(); await tick(); expect(log).toEqual(["a1", "a2", "b1"]);
    b.end(); await tick(); expect(log.at(-1)).toBe("a3"); c.end(); d.end(); await Promise.all([a, b, c, d].map((x) => x.done));
  });
  it("keeps a slot for browsing and caps slow work per user", async () => {
    const g = new Gate(4), log: string[] = [];
    const jobs = [job(g, log, "s1", 1, true), job(g, log, "s2", 1, true), job(g, log, "s3", 1, true), job(g, log, "t1", 2, true), job(g, log, "u1", 3, true)];
    await tick(); expect(log).toEqual(["s1", "s2", "t1"]);
    jobs.push(job(g, log, "browse", 4)); await tick(); expect(log.at(-1)).toBe("browse");
    jobs.forEach((j) => j.end()); await Promise.all(jobs.map((j) => j.done)); expect(log).toHaveLength(6); expect(g.running).toBe(0);
  });
  it("backs off when the server is full and still succeeds", async () => {
    const g = new Gate(5); let n = 0, relieved = 0;
    expect(await g.run({ user: 1, slow: false }, async () => { if (n++ < 2) throw Object.assign(new Error("full"), { code: "53300" }); return "ok"; }, async () => { relieved++; })).toBe("ok");
    expect(relieved).toBe(2); expect(g.limit).toBe(1);
  });
  it("never repeats work that has started", async () => {
    let n = 0;
    await expect(new Gate(2).run({ user: 1, slow: false }, async (started) => { started(); n++; throw Object.assign(new Error("full"), { code: "53300" }); })).rejects.toThrow("full");
    expect(n).toBe(1);
  });
  it("gives up after the wait, leaves the line on abort, passes other errors through", async () => {
    const g = new Gate(1), log: string[] = [], ctl = new AbortController();
    const a = job(g, log, "a", 1), b = job(g, log, "b", 2, false, ctl.signal);
    const gone = expect(b.done).rejects.toThrow(/Cancelled/); ctl.abort(); await gone;
    await expect(g.run({ user: 3, slow: false }, async () => 1, undefined, 30)).rejects.toThrow(/busy/);
    a.end(); await a.done; expect(log).toEqual(["a"]);
    await expect(g.run({ user: 1, slow: false }, async () => { throw new Error("syntax"); })).rejects.toThrow("syntax");
    await expect(g.run({ user: 1, slow: false }, async () => { throw Object.assign(new Error("x"), { code: "53300" }); }, undefined, 100)).rejects.toThrow(/no free connection/);
    expect(g.running).toBe(0);
  });
});
