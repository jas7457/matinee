import { describe, expect, it, vi } from "vitest";
import type { ClientTitle } from "@/components/titles-provider";
import { hasExtras, removeFromShelf, removedText, toggleLabel, toggleShelf, track, type Busy, type ShelfActions, type ShelfHost, type ShelfResult, type ShelfToast } from "./shelf-flow";

/** A fake page: the title map and the last toast. */
function page(titles: Record<number, ClientTitle> = {}) {
  const st = { titles: { ...titles } as Record<number, ClientTitle | undefined>, toast: null as ShelfToast | null, shown: [] as ShelfToast[], signIn: [] as string[] };
  const host: ShelfHost = {
    getTitle: (id) => st.titles[id],
    setTitle: (id, t) => void (t ? (st.titles[id] = t) : delete st.titles[id]),
    toast: (t) => {
      st.toast = t;
      st.shown.push(t);
      return () => void (st.toast === t && (st.toast = null));
    },
    signInFor: (a) => void st.signIn.push(a),
  };
  return { st, host };
}
const actions = (o: { remove?: ShelfResult | "throw"; restore?: ShelfResult | "throw"; clear?: boolean } = {}): ShelfActions => ({
  remove: vi.fn(async (): Promise<ShelfResult> => {
    if (o.remove === "throw") throw new Error("net");
    return o.remove ?? { ok: true as const, undo: "tok" };
  }),
  restore: vi.fn<ShelfActions["restore"]>(async () => {
    if (o.restore === "throw") throw new Error("net");
    return o.restore ?? { ok: true as const };
  }),
  clearProgress: vi.fn(async () => o.clear ?? true),
});
const want: ClientTitle = { status: "want_to_watch", rating: null, review: null };
const show: ClientTitle = { status: "watching", rating: null, review: null, episodes: 7 };

describe("the one-tap toggle's words", () => {
  it("the tooltip says what a tap does", () => {
    expect(toggleLabel(undefined)).toBe("Add to Want to watch");
    expect(toggleLabel(want)).toBe("Remove from Want to watch");
    expect(toggleLabel({ status: "watching", rating: null })).toBe("Remove from Watching");
    expect(toggleLabel({ status: "stopped", rating: null })).toBe("Remove from Stopped watching");
  });

  it("a title has 'extras' when it has a rating, a review, or a card only knows it has one", () => {
    expect(hasExtras(undefined)).toBe(false);
    expect(hasExtras(want)).toBe(false);
    expect(hasExtras({ status: "watched", rating: 8 })).toBe(true);
    expect(hasExtras({ status: "watched", rating: null, review: "x" })).toBe(true);
    expect(hasExtras({ status: "watched", rating: null, hasReview: true })).toBe(true);
    expect(hasExtras({ status: "watched", rating: null, review: "", hasReview: false })).toBe(false);
  });
});

/** The provider's wiring of `toggleShelf` onto the flow, with the real removeFromShelf and fake actions. */
function wired(titles: Record<number, ClientTitle>, a: ShelfActions, add = vi.fn<(id: number) => Promise<void>>(async () => {})) {
  const { st, host } = page(titles);
  const busy: Busy = new Set();
  const confirm = vi.fn();
  const toggle = (id: number, focusUndo?: boolean) =>
    toggleShelf({ busy, get: host.getTitle, add, remove: (k, o) => removeFromShelf(host, a, k, o) }, id, { focusUndo, confirm });
  return { st, busy, confirm, toggle, add };
}
const later = () => new Promise((r) => setTimeout(r, 0));

describe("toggleShelf", () => {
  it("not on a shelf adds Want to watch; on a bare shelf entry it removes (the server is told onlyIfBare) with Undo", async () => {
    const a = actions();
    const w = wired({ 6: want }, a);
    w.toggle(5);
    expect(w.add).toHaveBeenCalledWith(5);
    expect(a.remove).not.toHaveBeenCalled();
    w.toggle(6);
    await later();
    expect(a.remove).toHaveBeenCalledWith(6, { onlyIfBare: true });
    expect(w.st.titles[6]).toBeUndefined();
    expect(w.st.toast?.undo).toBeTypeOf("function");
    expect(w.confirm).not.toHaveBeenCalled();
  });

  it("a rated title is never removed by a tap: nothing is sent, the confirm opens instead", async () => {
    const a = actions();
    const w = wired({ 5: { status: "watched", rating: 16 } }, a);
    w.toggle(5);
    await later();
    expect(a.remove).not.toHaveBeenCalled();
    expect(w.confirm).toHaveBeenCalledTimes(1);
    expect(w.st.titles[5]).toEqual({ status: "watched", rating: 16 });
    expect(w.st.toast).toBeNull();
  });

  it("neither is a title a card knows has a review (hasReview)", async () => {
    const a = actions();
    const w = wired({ 5: { status: "watched", rating: null, hasReview: true } }, a);
    w.toggle(5);
    expect(a.remove).not.toHaveBeenCalled();
    expect(w.confirm).toHaveBeenCalledTimes(1);
  });

  it("the server safety net: a title the browser thought bare but has a rating (rated in another tab) comes back, no toast, and the confirm opens", async () => {
    const a = actions({ remove: { ok: false, signedIn: true, error: "This also deletes your rating and review.", code: "has_extras", extras: { rating: 12, review: true } } });
    const w = wired({ 5: want }, a);
    w.toggle(5);
    await later();
    expect(a.remove).toHaveBeenCalledWith(5, { onlyIfBare: true });
    expect(w.st.titles[5]).toEqual({ ...want, rating: 12, hasReview: true });
    expect(w.st.toast).toBeNull();
    expect(w.confirm).toHaveBeenCalledTimes(1);
    // …and a second tap now goes straight to the confirm without asking the server
    w.toggle(5);
    expect(a.remove).toHaveBeenCalledTimes(1);
    expect(w.confirm).toHaveBeenCalledTimes(2);
  });

  it("a double-click can't remove and then re-add: taps while a write for the title is in flight are ignored", async () => {
    let release!: (r: ShelfResult) => void;
    const a = actions();
    a.remove = vi.fn(() => new Promise<ShelfResult>((r) => (release = r)));
    const w = wired({ 5: want }, a);
    w.toggle(5);
    expect(w.busy.has(5)).toBe(true);
    // the optimistic removal already emptied the title: the second tap must not read that as "add"
    w.toggle(5);
    w.toggle(5);
    expect(w.add).not.toHaveBeenCalled();
    expect(a.remove).toHaveBeenCalledTimes(1);
    release({ ok: true, undo: "tok" });
    await later();
    expect(w.busy.has(5)).toBe(false);
    expect(w.st.toast?.undo).toBeTypeOf("function");
    // once it has settled the next tap is a new toggle (adds it back)
    w.toggle(5);
    expect(w.add).toHaveBeenCalledTimes(1);
  });

  it("in flight is per title, and an add is guarded too", async () => {
    let done!: () => void;
    const add = vi.fn(() => new Promise<void>((r) => (done = r)));
    const a = actions();
    const w = wired({ 6: want }, a, add);
    w.toggle(5);
    w.toggle(5);
    expect(add).toHaveBeenCalledTimes(1);
    w.toggle(6); // another title is not blocked
    await later();
    expect(a.remove).toHaveBeenCalledWith(6, { onlyIfBare: true });
    done();
    await later();
    expect(w.busy.size).toBe(0);
  });

  it("`track` frees the title when the work fails too", async () => {
    const busy: Busy = new Set();
    await track(busy, 3, Promise.reject(new Error("x"))).catch(() => {});
    expect(busy.size).toBe(0);
  });

  it("an Undo in flight also holds the title", async () => {
    const busy: Busy = new Set();
    const a = actions();
    let release!: (r: ShelfResult) => void;
    a.restore = vi.fn((id: number) => track(busy, id, new Promise<ShelfResult>((r) => (release = r))));
    const { st, host } = page({ 5: want });
    await removeFromShelf(host, a, 5);
    const undo = st.toast!.undo!();
    expect(busy.has(5)).toBe(true);
    release({ ok: true });
    await undo;
    expect(busy.has(5)).toBe(false);
  });
});

describe("removeFromShelf", () => {
  it("takes the title off at once and offers Undo", async () => {
    const { st, host } = page({ 5: want });
    const a = actions();
    expect(await removeFromShelf(host, a, 5)).toBe(true);
    expect(a.remove).toHaveBeenCalledWith(5, undefined);
    expect(st.titles[5]).toBeUndefined();
    expect(st.toast?.text).toBe("Removed from Want to watch");
    expect(st.toast?.undo).toBeTypeOf("function");
  });

  it("the toast names the shelf it was on, whichever it was", async () => {
    for (const status of ["watching", "watched", "stopped"] as const) {
      const { st, host } = page({ 5: { status, rating: null } });
      await removeFromShelf(host, actions(), 5);
      expect(st.toast?.text).toBe(removedText(status));
    }
  });

  it("Undo gives the server's token back and restores exactly the previous entry (shelf, rating, review, episode count)", async () => {
    const prev: ClientTitle = { status: "watched", rating: 18, review: "Great", reviewVisibility: "friends", episodes: 0 };
    const { st, host } = page({ 5: prev });
    const a = actions();
    await removeFromShelf(host, a, 5);
    expect(st.toast?.text).toBe("Removed from Watched, with your rating and review");
    expect(st.toast?.ms).toBeGreaterThan(8000);
    await st.toast!.undo!();
    expect(a.restore).toHaveBeenCalledWith(5, "tok", prev);
    expect(st.titles[5]).toEqual(prev);
    expect(st.toast).toBeNull();
  });

  it("the server's word on what was deleted wins over what the browser knew (a card has no review)", async () => {
    const { st, host } = page({ 5: { status: "watched", rating: null } });
    await removeFromShelf(host, actions({ remove: { ok: true, undo: "t", lost: ["review"] } }), 5);
    expect(st.toast?.text).toBe("Removed from Watched, with your review");
  });

  it("a show keeps its episode progress: removing never clears it, and Undo restores the Watching entry with its count", async () => {
    const { st, host } = page({ [-9]: show });
    const a = actions();
    await removeFromShelf(host, a, -9);
    expect(a.clearProgress).not.toHaveBeenCalled();
    await st.toast!.undo!();
    expect(st.titles[-9]).toEqual(show);
  });

  it("'Remove and clear' clears the progress and offers no Undo (it deletes more than the shelf row)", async () => {
    const { st, host } = page({ [-9]: show });
    const a = actions();
    await removeFromShelf(host, a, -9, { clearProgress: true });
    expect(a.clearProgress).toHaveBeenCalledWith(-9);
    expect(st.titles[-9]).toBeUndefined();
    expect(st.toast).toBeNull();
  });

  it("a failed clear still removed the shelf row and says so", async () => {
    const { st, host } = page({ [-9]: show });
    await removeFromShelf(host, actions({ clear: false }), -9, { clearProgress: true });
    expect(st.titles[-9]).toBeUndefined();
    expect(st.toast?.text).toMatch(/couldn’t clear/);
  });

  it("a refused removal flips back with the message (and a network error too)", async () => {
    for (const remove of [{ ok: false, signedIn: true, error: "Slow down." } as const, "throw" as const]) {
      const { st, host } = page({ 5: want });
      expect(await removeFromShelf(host, actions({ remove }), 5)).toBe(false);
      expect(st.titles[5]).toEqual(want);
      expect(st.toast?.text).toBe(remove === "throw" ? "Couldn’t save. Please try again." : "Slow down.");
    }
  });

  it("a session that ended sends the visitor to sign-in for the same removal", async () => {
    const { st, host } = page({ 5: want });
    await removeFromShelf(host, actions({ remove: { ok: false, signedIn: false, error: "Sign in" } }), 5);
    expect(st.signIn).toEqual(["status.remove.5"]);
    expect(st.titles[5]).toEqual(want);
    expect(st.toast).toBeNull();
  });

  it("a failed Undo takes the entry off again, says so, and keeps the Undo button so it can be retried", async () => {
    const { st, host } = page({ 5: want });
    const a = actions({ restore: { ok: false, signedIn: true, error: "no" } });
    await removeFromShelf(host, a, 5);
    const undoToast = st.toast!;
    await undoToast.undo!();
    expect(st.titles[5]).toBeUndefined();
    expect(st.toast?.text).toBe("Couldn’t undo. Please try again.");
    expect(st.shown.filter((t) => t.undo)).toHaveLength(1);
    // the same toast's Undo still works: this time the server accepts
    (a.restore as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: true });
    await undoToast.undo!();
    expect(st.titles[5]).toEqual(want);
    expect(a.restore).toHaveBeenCalledTimes(2);
  });

  it("Undo after the title was put back on a shelf meanwhile still sends the restore (the server merges); an 'Already back on …' toast says how it went", async () => {
    const prev: ClientTitle = { status: "watched", rating: 18, review: "Great" };
    const { st, host } = page({ 5: prev });
    const a = actions({ restore: { ok: true, outcome: "merged", shelf: "watching", gained: ["rating", "review"] } });
    await removeFromShelf(host, a, 5);
    const undo = st.toast!.undo!;
    st.titles[5] = { status: "watching", rating: null };
    await undo();
    expect(a.restore).toHaveBeenCalledWith(5, "tok", prev);
    expect(st.titles[5]).toMatchObject({ status: "watching", rating: 18, review: "Great", hasReview: true });
    expect(st.toast?.text).toBe("Already back on Watching, now with your rating and review");
  });

  it("Undo when the server says it was already back with nothing to add: 'Already back on …', the current shelf stays", async () => {
    const { st, host } = page({ 5: want });
    await removeFromShelf(host, actions({ restore: { ok: true, outcome: "kept", shelf: "watched", gained: [] } }), 5);
    const undo = st.toast!.undo!;
    st.titles[5] = { status: "watched", rating: 8 };
    await undo();
    expect(st.titles[5]).toEqual({ status: "watched", rating: 8 });
    expect(st.toast?.text).toBe("Already back on Watched");
  });

  it("Undo of the empty re-added row: the server took the removed row, so the entry is the removed one again", async () => {
    const prev: ClientTitle = { status: "watched", rating: 18, review: "Great" };
    const { st, host } = page({ 5: prev });
    await removeFromShelf(host, actions({ restore: { ok: true, outcome: "restored", shelf: "watched", gained: [] } }), 5);
    const undo = st.toast!.undo!;
    st.titles[5] = want;
    await undo();
    expect(st.titles[5]).toEqual(prev);
    expect(st.toast).toBeNull();
  });

  it("a second Undo click while the first is on its way does nothing", async () => {
    const { st, host } = page({ 5: want });
    const a = actions();
    let release!: (r: ShelfResult) => void;
    a.restore = vi.fn(() => new Promise<ShelfResult>((r) => (release = r)));
    await removeFromShelf(host, a, 5);
    const first = st.toast!.undo!();
    await st.toast!.undo!();
    release({ ok: true });
    await first;
    expect(a.restore).toHaveBeenCalledTimes(1);
  });

  it("no token and the title is on a shelf meanwhile: the fallback would overwrite a newer choice, so nothing is sent", async () => {
    const { st, host } = page({ 5: want });
    const a = actions({ remove: { ok: true } });
    await removeFromShelf(host, a, 5);
    const undo = st.toast!.undo!;
    st.titles[5] = { status: "watching", rating: null };
    await undo();
    expect(a.restore).not.toHaveBeenCalled();
    expect(st.titles[5]?.status).toBe("watching");
    expect(st.toast?.text).toBe("Already back on Watching");
  });

  it("without a token the toast doesn't promise the rating and review back", async () => {
    const { st, host } = page({ 5: { status: "watched", rating: 12, review: "x" } });
    await removeFromShelf(host, actions({ remove: { ok: true } }), 5);
    expect(st.toast?.text).toBe("Removed from Watched");
    expect(st.toast?.ms).toBeUndefined();
  });

  it("no token (nothing was sent back): Undo still restores the entry through the fallback", async () => {
    const { st, host } = page({ 5: want });
    const a = actions({ remove: { ok: true } });
    await removeFromShelf(host, a, 5);
    await st.toast!.undo!();
    expect(a.restore).toHaveBeenCalledWith(5, undefined, want);
    expect(st.titles[5]).toEqual(want);
  });

  it("a removal done from the keyboard asks for focus on Undo", async () => {
    const { st, host } = page({ 5: want });
    await removeFromShelf(host, actions(), 5, { focusUndo: true });
    expect(st.toast?.focusUndo).toBe(true);
  });
});
