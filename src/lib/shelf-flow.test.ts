import { describe, expect, it, vi } from "vitest";
import type { ClientTitle } from "@/components/titles-provider";
import { removeFromShelf, removedText, toggleLabel, toggleTarget, type ShelfActions, type ShelfHost, type ShelfResult, type ShelfToast } from "./shelf-flow";

/** A fake page: the title map and the last toast. */
function page(titles: Record<number, ClientTitle> = {}) {
  const st = { titles: { ...titles } as Record<number, ClientTitle | undefined>, toast: null as ShelfToast | null, signIn: [] as string[] };
  const host: ShelfHost = {
    getTitle: (id) => st.titles[id],
    setTitle: (id, t) => void (t ? (st.titles[id] = t) : delete st.titles[id]),
    toast: (t) => void (st.toast = t),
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

describe("the one-tap toggle", () => {
  it("not on a shelf adds Want to watch, on any shelf removes", () => {
    expect(toggleTarget(undefined)).toBe("add");
    for (const status of ["want_to_watch", "watching", "watched", "stopped"] as const) expect(toggleTarget({ status, rating: null })).toBe("remove");
  });

  it("labels say what a tap does", () => {
    expect(toggleLabel(undefined)).toBe("Add to Want to watch");
    expect(toggleLabel(want)).toBe("Remove from Want to watch");
    expect(toggleLabel({ status: "watching", rating: null })).toBe("Remove from Watching");
    expect(toggleLabel({ status: "stopped", rating: null })).toBe("Remove from Stopped watching");
  });
});

describe("removeFromShelf", () => {
  it("takes the title off at once and offers Undo", async () => {
    const { st, host } = page({ 5: want });
    const a = actions();
    expect(await removeFromShelf(host, a, 5)).toBe(true);
    expect(a.remove).toHaveBeenCalledWith(5);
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

  it("a failed Undo takes the entry off again and says so", async () => {
    const { st, host } = page({ 5: want });
    await removeFromShelf(host, actions({ restore: { ok: false, signedIn: true, error: "no" } }), 5);
    await st.toast!.undo!();
    expect(st.titles[5]).toBeUndefined();
    expect(st.toast?.text).toBe("Couldn’t undo. Please try again.");
  });

  it("Undo after the title was put back on a shelf meanwhile changes nothing (the newer choice wins)", async () => {
    const { st, host } = page({ 5: want });
    const a = actions();
    await removeFromShelf(host, a, 5);
    const undo = st.toast!.undo!;
    st.titles[5] = { status: "watching", rating: null };
    await undo();
    expect(a.restore).not.toHaveBeenCalled();
    expect(st.titles[5]?.status).toBe("watching");
    expect(st.toast).toBeNull();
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
