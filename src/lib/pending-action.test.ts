import { describe, expect, it } from "vitest";
import { PENDING_KEY, PENDING_TTL_MS, startPending, takePending } from "./pending-action";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const NONCE = "0123456789abcdef01234567";

describe("?do= replay needs the nonce this tab stored", () => {
  it("the normal flow: start → back from sign-in → replayed once, then consumed", () => {
    const store = memory();
    const param = startPending("ni.on.-123", store, 1000);
    expect(param).toMatch(/^ni\.on\.-123\.[a-f0-9]{24}$/);
    const r = takePending(param, store, 1000 + 60_000);
    expect(r).toEqual({ ours: true, action: { verb: "ni", arg: "on", id: -123 } });
    expect(store.m.has(PENDING_KEY)).toBe(false);
    // the same URL again (reload, back button) does nothing
    expect(takePending(param, store, 1000 + 61_000)).toEqual({ ours: true, action: null });
  });

  it("a crafted or old link without a nonce is recognised (to be removed from the URL) but never replayed", () => {
    const store = memory();
    for (const bad of ["ni.on.123", "status.remove.5", "status.watched.9", "rate.20.9", "review.0.9"]) {
      expect(takePending(bad, store)).toEqual({ ours: true, action: null });
    }
    // not even with a stored record of a different action
    startPending("ni.off.7", store, 1000, NONCE);
    expect(takePending("ni.on.7", store, 1000)).toEqual({ ours: true, action: null });
    expect(store.m.has(PENDING_KEY)).toBe(true); // the real one is still waiting
  });

  it("a guessed or wrong nonce, a different action under the right nonce, and an empty store don't replay", () => {
    const store = memory();
    startPending("status.remove.5", store, 1000, NONCE);
    expect(takePending(`status.remove.5.${"f".repeat(24)}`, store, 1000).action).toBeNull();
    expect(takePending(`status.watched.5.${NONCE}`, store, 1000).action).toBeNull(); // nonce right, action swapped
    expect(takePending(`status.remove.6.${NONCE}`, store, 1000).action).toBeNull(); // title swapped
    expect(takePending(`status.remove.5.${NONCE}`, memory(), 1000).action).toBeNull(); // another tab / browser: nothing stored
    expect(takePending(`status.remove.5.${NONCE}`, null, 1000).action).toBeNull();
    expect(takePending(`status.remove.5.${NONCE}`, store, 1000).action).toEqual({ verb: "status", arg: "remove", id: 5 });
  });

  it("expires after the TTL", () => {
    const store = memory();
    startPending("ni.on.1", store, 0, NONCE);
    expect(takePending(`ni.on.1.${NONCE}`, store, PENDING_TTL_MS + 1).action).toBeNull();
  });

  it("things that are not ours are left alone; blocked storage never throws", () => {
    expect(takePending(null, memory())).toEqual({ ours: false, action: null });
    expect(takePending("join", memory())).toEqual({ ours: false, action: null });
    expect(takePending("ep.2.5", memory())).toEqual({ ours: false, action: null });
    const blocked = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
    expect(() => startPending("ni.on.1", blocked)).not.toThrow();
    expect(takePending(`ni.on.1.${NONCE}`, blocked)).toEqual({ ours: true, action: null });
  });
});
