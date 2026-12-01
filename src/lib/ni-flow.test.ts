import { describe, expect, it, vi } from "vitest";
import type { ClientTitle } from "@/components/titles-provider";
import { mergeNiKeys, toggleNotInterested, wantToWatchClearsNi, type NiActions, type NiHost, type NiResult } from "./ni-flow";

/** A fake page: the mark set, the title map, and the last toast. */
function page(titles: Record<number, ClientTitle> = {}, marked: number[] = []) {
  const st = { titles: { ...titles } as Record<number, ClientTitle | undefined>, marked: new Set(marked), toast: null as null | { text: string; undo?: () => Promise<void> }, signIn: [] as string[] };
  const host: NiHost = {
    getTitle: (id) => st.titles[id],
    setNi: (id, on) => void (on ? st.marked.add(id) : st.marked.delete(id)),
    setTitle: (id, t) => void (t ? (st.titles[id] = t) : delete st.titles[id]),
    toast: (t) => {
      st.toast = t;
      return () => void (st.toast === t && (st.toast = null));
    },
    signInFor: (a) => void st.signIn.push(a),
  };
  return { st, host };
}
const actions = (o: Partial<Record<keyof NiActions, NiResult | "throw">> = {}): NiActions => {
  const f = (k: keyof NiActions, dflt: NiResult) => vi.fn(async () => { const r = o[k] ?? dflt; if (r === "throw") throw new Error("net"); return r; });
  return { mark: f("mark", { ok: true }), unmark: f("unmark", { ok: true }), undo: f("undo", { ok: true }) };
};
const want: ClientTitle = { status: "want_to_watch", rating: null, review: null };

describe("toggleNotInterested", () => {
  it("marks a title on Want to watch: leaves the shelf, toast says so, Undo calls the exact-undo action and puts the entry back", async () => {
    const { st, host } = page({ 5: want });
    const a = actions({ mark: { ok: true, removedFromWant: true } });
    await toggleNotInterested(host, a, 5, true);
    expect(st.marked.has(5)).toBe(true);
    expect(st.titles[5]).toBeUndefined();
    expect(st.toast?.text).toBe("Not interested. Removed from Want to watch.");
    await st.toast!.undo!();
    expect(a.undo).toHaveBeenCalledWith(5);
    expect(st.marked.has(5)).toBe(false);
    expect(st.titles[5]).toEqual(want);
    expect(st.toast).toBeNull();
  });

  it("un-marking a title that was already marked is a plain un-mark: no Undo is offered, so an earlier mark can never be deleted by an Undo", async () => {
    const { st, host } = page({}, [5]);
    const a = actions();
    await toggleNotInterested(host, a, 5, false);
    expect(a.unmark).toHaveBeenCalledWith(5);
    expect(a.undo).not.toHaveBeenCalled();
    expect(st.marked.has(5)).toBe(false);
    expect(st.toast).toBeNull();
  });

  it("a failed Undo puts the mark back and says so", async () => {
    const { st, host } = page({ 5: want });
    await toggleNotInterested(host, actions({ mark: { ok: true, removedFromWant: true }, undo: { ok: false, signedIn: true, error: "no" } }), 5, true);
    await st.toast!.undo!();
    expect(st.marked.has(5)).toBe(true);
    expect(st.titles[5]).toBeUndefined();
    expect(st.toast?.text).toBe("Couldn’t undo. Please try again.");
  });

  it("an entry with a rating stays; nothing to put back on Undo", async () => {
    const rated: ClientTitle = { status: "want_to_watch", rating: 12, review: null };
    const { st, host } = page({ 5: rated });
    await toggleNotInterested(host, actions(), 5, true);
    expect(st.titles[5]).toEqual(rated);
    expect(st.toast?.text).toBe("Not interested. We’ll hide it from discovery.");
  });

  it("rolls back on refusal or a thrown request, and a signed-out reply goes to sign-in", async () => {
    for (const bad of [{ ok: false, signedIn: true, error: "Slow down" } as NiResult, "throw" as const]) {
      const { st, host } = page({ 5: want });
      await toggleNotInterested(host, actions({ mark: bad }), 5, true);
      expect(st.marked.has(5)).toBe(false);
      expect(st.titles[5]).toEqual(want);
      expect(st.toast?.text).toBe(bad === "throw" ? "Couldn’t save. Please try again." : "Slow down");
    }
    const { st, host } = page({}, [6]);
    await toggleNotInterested(host, actions({ unmark: { ok: false, signedIn: false, error: "Sign in" } }), 6, false);
    expect(st.marked.has(6)).toBe(true);
    expect(st.signIn).toEqual(["ni.off.6"]);
  });
});

describe("Want to watch clears Not interested, and gives it back if the write fails", () => {
  it("success: the mark is gone", async () => {
    const { st, host } = page({}, [5]);
    expect(await wantToWatchClearsNi(host, 5, true, async () => true)).toBe(true);
    expect(st.marked.has(5)).toBe(false);
  });
  it("hidden at once, restored when the write fails", async () => {
    const { st, host } = page({}, [5]);
    let seenDuring = true;
    const ok = await wantToWatchClearsNi(host, 5, true, async () => { seenDuring = st.marked.has(5); return false; });
    expect(seenDuring).toBe(false);
    expect(ok).toBe(false);
    expect(st.marked.has(5)).toBe(true);
  });
  it("a title that was not marked is not touched", async () => {
    const { st, host } = page();
    await wantToWatchClearsNi(host, 5, false, async () => false);
    expect(st.marked.size).toBe(0);
  });
});

describe("search markers", () => {
  it("a new server array adds to what Load more found instead of replacing it", () => {
    const afterLoadMore = new Set([3, -4]);
    const next = mergeNiKeys(afterLoadMore, [1, 3]);
    expect([...next].sort((a, b) => a - b)).toEqual([-4, 1, 3]);
    expect(afterLoadMore.size).toBe(2); // the old set is not mutated
    expect(mergeNiKeys(new Set(), [])).toEqual(new Set());
  });
});
