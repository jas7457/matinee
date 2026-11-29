import { describe, expect, it } from "vitest";
import { TtlCache } from "./ttl-cache";

describe("TtlCache", () => {
  it("keeps a value until its time is up, then loads again", async () => {
    let now = 0;
    const c = new TtlCache<number>(10, 1000, () => now);
    let loads = 0;
    const load = async () => ++loads;
    expect(await c.getOrLoad("a", load)).toBe(1);
    now = 999;
    expect(await c.getOrLoad("a", load)).toBe(1);
    now = 1000;
    expect(await c.getOrLoad("a", load)).toBe(2);
    expect(loads).toBe(2);
  });
  it("the least recently used entry goes first once it is full", async () => {
    const c = new TtlCache<number>(2, 1000, () => 0);
    c.set("a", 1);
    c.set("b", 2);
    expect(c.get("a")).toBe(1); // a is now the most recent
    c.set("c", 3);
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBe(1);
    expect(c.get("c")).toBe(3);
    expect(c.size).toBe(2);
  });
  it("callers asking for the same key at once share one load; a failed load is not kept", async () => {
    const c = new TtlCache<number>(10, 1000);
    let loads = 0;
    const slow = async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 5));
      return 7;
    };
    expect(await Promise.all([c.getOrLoad("k", slow), c.getOrLoad("k", slow), c.getOrLoad("k", slow)])).toEqual([7, 7, 7]);
    expect(loads).toBe(1);
    let tries = 0;
    const flaky = async () => {
      if (++tries === 1) throw new Error("boom");
      return 9;
    };
    await expect(c.getOrLoad("f", flaky)).rejects.toThrow("boom");
    expect(await c.getOrLoad("f", flaky)).toBe(9);
  });
  it("falsy values (0, empty) are cached too", async () => {
    const c = new TtlCache<number>(10, 1000);
    let loads = 0;
    await c.getOrLoad("z", async () => (loads++, 0));
    await c.getOrLoad("z", async () => (loads++, 0));
    expect(loads).toBe(1);
  });
});
