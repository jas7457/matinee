import type { ClientTitle } from "@/components/titles-provider";
import { SHELF_LABEL, type Shelf } from "./shelves";

/**
 * The client side of the one-tap shelf toggle: tapping a title that is on a shelf takes it off at once, with an Undo toast that puts back exactly
 * what was there (shelf, rating, review, dates: the server hands the browser a signed token for the deleted row, see `title-undo.ts`; a show's episode
 * progress is never touched by a plain removal, only by "Remove and clear"). **A tap never deletes a rating or review without asking**: a title that has
 * one opens the menu's confirm instead (`toggleShelf`), and the server enforces it too (`onlyIfBare` → `has_extras`). Browser pieces are injected (the
 * provider passes state setters and the server actions; tests pass fakes). Optimistic: flips back, with a message, when the server refuses.
 */
export type ShelfResult =
  | {
      ok: true;
      undo?: string;
      /** What was deleted with the shelf row (the server knows; the browser may not, e.g. a card has no review). */
      lost?: ("rating" | "review")[];
      /** Restore only: restored = the removed row is back; merged / kept = the title was back on a shelf meanwhile (`shelf`), a merge also got its `gained` rating / review back. */
      outcome?: "restored" | "merged" | "kept";
      shelf?: Shelf;
      gained?: ("rating" | "review")[];
    }
  | { ok: false; signedIn: boolean; error: string; /** `has_extras`: nothing was removed because the title has a rating and / or review (`extras`). */ code?: "has_extras"; extras?: { rating: number | null; review: boolean } };
export type ShelfToast = { text: string; undo?: () => Promise<void>; /** Move keyboard focus to Undo (the removal came from the keyboard). */ focusUndo?: boolean; /** Show it this long (ms) instead of the default. */ ms?: number };
/** Closes the toast it came from. */
export type DismissToast = () => void;
export type ShelfHost = {
  getTitle: (id: number) => ClientTitle | undefined;
  /** Replace (or with undefined remove) the title's shelf entry. */
  setTitle: (id: number, t: ClientTitle | undefined) => void;
  /** Show a toast (they stack: an Undo toast is never replaced by another one); answers how to close it. */
  toast: (t: ShelfToast) => DismissToast | void;
  signInFor: (action: string) => void;
};
export type ShelfActions = {
  remove: (id: number, opts?: { onlyIfBare?: boolean }) => Promise<ShelfResult>;
  /** Put the removed row back: with the server's token, else (no token) just the shelf it was on. */
  restore: (id: number, undo: string | undefined, prev: ClientTitle) => Promise<ShelfResult>;
  /** "Remove and clear" (a show): also delete the episode watches, ratings and reviews. */
  clearProgress: (id: number) => Promise<boolean>;
};

const failed: ShelfResult = { ok: false, signedIn: true, error: "Couldn’t save. Please try again." };
const attempt = (p: Promise<ShelfResult>): Promise<ShelfResult> => p.catch(() => failed);

export const removedText = (status: Shelf) => `Removed from ${SHELF_LABEL[status]}`;
const list = (xs: string[]) => xs.join(" and ");

/** Removing this title would also delete a rating or a review (a card knows the review only as `hasReview`). */
export const hasExtras = (t: ClientTitle | undefined): boolean => !!t && (t.rating !== null || !!t.review || !!t.hasReview);

/**
 * Take a title off its shelf (signed in). Without `clearProgress` the toast offers Undo, which restores the row exactly (also when the title was put back
 * meanwhile: the server merges, see `restoreTitle`). `clearProgress` is the explicit, confirmed "Remove and clear": no Undo (it deletes more than the
 * shelf row). `onlyIfBare` (the one-tap toggle): the server removes only a title with no rating / review; when it has one, nothing is removed, the entry is
 * put back and `onHasExtras` runs (the caller opens the confirm). Resolves true when removed.
 */
export async function removeFromShelf(host: ShelfHost, actions: ShelfActions, id: number, opts: { clearProgress?: boolean; focusUndo?: boolean; onlyIfBare?: boolean; onHasExtras?: () => void } = {}): Promise<boolean> {
  const action = `status.remove.${id}`;
  const prev = host.getTitle(id);
  host.setTitle(id, undefined);
  const res = await attempt(actions.remove(id, opts.onlyIfBare ? { onlyIfBare: true } : undefined));
  if (!res.ok) {
    const known: ClientTitle | undefined = prev && res.code === "has_extras" && res.extras ? { ...prev, rating: res.extras.rating, ...(res.extras.review ? { hasReview: true } : {}) } : prev;
    host.setTitle(id, known);
    if (res.code === "has_extras") opts.onHasExtras?.();
    else if (!res.signedIn) host.signInFor(action);
    else host.toast({ text: res.error });
    return false;
  }
  if (opts.clearProgress && id < 0) {
    // The shelf row is gone either way; a failed clear only leaves the (harmless) watches, which come back if the show is re-added.
    const cleared = await actions.clearProgress(id).catch(() => false);
    if (!cleared) host.toast({ text: "Removed, but we couldn’t clear your episode progress. It comes back if you add the show again." });
    return true;
  }
  if (!prev) return true;
  // The server's word on what went wins over what the browser knew (a card has no review text).
  const extras = list(res.lost ?? [prev.rating !== null ? "rating" : "", prev.review || prev.hasReview ? "review" : ""].filter(Boolean));
  let undoing = false;
  const dismiss = host.toast({
    // Only said when the server confirms it took them (a restore without a token can't bring them back, so it isn't promised).
    text: removedText(prev.status) + (extras && res.undo ? `, with your ${extras}` : ""),
    // Taking a rated / reviewed title off its shelf deletes those too (Undo brings them back): leave more time.
    ms: extras && res.undo ? 12_000 : undefined,
    focusUndo: opts.focusUndo,
    undo: async () => {
      if (undoing) return;
      const cur = host.getTitle(id);
      if (cur && !res.undo) {
        // Without a token the fallback would only move the title to the old shelf over a newer choice: that newer choice wins.
        dismiss?.();
        host.toast({ text: `Already back on ${SHELF_LABEL[cur.status]}` });
        return;
      }
      undoing = true;
      // Back on a shelf meanwhile: keep what is shown until the server says which row won.
      if (!cur) host.setTitle(id, prev);
      const r = await attempt(actions.restore(id, res.undo, prev));
      undoing = false;
      if (!r.ok) {
        // The toast and its Undo stay, so it can be tried again.
        if (!cur) host.setTitle(id, undefined);
        host.toast({ text: "Couldn’t undo. Please try again." });
        return;
      }
      dismiss?.();
      if (r.outcome === "merged" || r.outcome === "kept") {
        const shelf = r.shelf ?? cur?.status ?? prev.status;
        const gained = r.gained ?? [];
        host.setTitle(id, { ...(cur ?? prev), status: shelf, ...(gained.includes("rating") ? { rating: prev.rating } : {}), ...(gained.includes("review") ? { review: prev.review, hasReview: true } : {}) });
        host.toast({ text: `Already back on ${SHELF_LABEL[shelf]}${gained.length ? `, now with your ${list(gained)}` : ""}` });
        return;
      }
      host.setTitle(id, prev);
    },
  });
  return true;
}

/** The titles whose shelf write is still on its way: a second tap on the same title waits for it (see `toggleShelf`). Shared by every control of a page. */
export type Busy = Set<number>;

/** Run `work` with `id` marked as in flight, until it settles. */
export function track<T>(busy: Busy, id: number, work: Promise<T>): Promise<T> {
  busy.add(id);
  return work.finally(() => busy.delete(id));
}

/**
 * The one-tap toggle's decision. Not on a shelf: add Want to watch. On a shelf: take it off with Undo, unless that would delete a rating or review: then
 * nothing happens yet and `confirm` runs (the menu with its confirm opens). While a write for the same title is in flight the tap is ignored (a
 * double-click must not remove and then re-add an empty entry, leaving Undo with nothing to undo).
 */
export function toggleShelf(
  deps: { busy: Busy; get: (id: number) => ClientTitle | undefined; add: (id: number) => Promise<unknown>; remove: (id: number, opts: { focusUndo?: boolean; onlyIfBare: true; onHasExtras: () => void }) => Promise<unknown> },
  id: number,
  opts: { focusUndo?: boolean; confirm: () => void },
): void {
  if (deps.busy.has(id)) return;
  const cur = deps.get(id);
  if (!cur) void track(deps.busy, id, deps.add(id));
  else if (hasExtras(cur)) opts.confirm();
  else void track(deps.busy, id, deps.remove(id, { focusUndo: opts.focusUndo, onlyIfBare: true, onHasExtras: opts.confirm }));
}

/** Words for the toggle's tooltip: what a tap does. (The accessible name stays put and `aria-pressed` carries the state.) */
export const toggleLabel = (cur: ClientTitle | undefined): string => (cur ? `Remove from ${SHELF_LABEL[cur.status]}` : `Add to ${SHELF_LABEL.want_to_watch}`);
