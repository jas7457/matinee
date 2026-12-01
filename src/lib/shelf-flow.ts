import type { ClientTitle } from "@/components/titles-provider";
import { SHELF_LABEL, type Shelf } from "./shelves";

/**
 * The client side of the one-tap shelf toggle: tapping a title that is on a shelf takes it off at once, with an Undo toast that puts back exactly
 * what was there (shelf, rating, review, dates: the server hands the browser a signed token for the deleted row, see `title-undo.ts`; a show's episode
 * progress is never touched by a plain removal, only by "Remove and clear"). Browser pieces are injected (the provider passes state setters and the
 * server actions; tests pass fakes). Optimistic: flips back, with a message, when the server refuses.
 */
export type ShelfResult = { ok: true; undo?: string; /** What was deleted with the shelf row (the server knows; the browser may not, e.g. a card has no review). */ lost?: ("rating" | "review")[] } | { ok: false; signedIn: boolean; error: string };
export type ShelfToast = { text: string; undo?: () => Promise<void>; /** Move keyboard focus to Undo (the removal came from the keyboard). */ focusUndo?: boolean; /** Show it this long (ms) instead of the default. */ ms?: number };
export type ShelfHost = {
  getTitle: (id: number) => ClientTitle | undefined;
  /** Replace (or with undefined remove) the title's shelf entry. */
  setTitle: (id: number, t: ClientTitle | undefined) => void;
  toast: (t: ShelfToast | null) => void;
  signInFor: (action: string) => void;
};
export type ShelfActions = {
  remove: (id: number) => Promise<ShelfResult>;
  /** Put the removed row back: with the server's token, else (no token) just the shelf it was on. */
  restore: (id: number, undo: string | undefined, prev: ClientTitle) => Promise<ShelfResult>;
  /** "Remove and clear" (a show): also delete the episode watches, ratings and reviews. */
  clearProgress: (id: number) => Promise<boolean>;
};

const failed: ShelfResult = { ok: false, signedIn: true, error: "Couldn’t save. Please try again." };
const attempt = (p: Promise<ShelfResult>): Promise<ShelfResult> => p.catch(() => failed);

export const removedText = (status: Shelf) => `Removed from ${SHELF_LABEL[status]}`;

/**
 * Take a title off its shelf (signed in). Without `clearProgress` the toast offers Undo, which restores the row exactly (and does nothing if the
 * title has been put back on a shelf meanwhile, so it never overwrites a newer choice). `clearProgress` is the explicit, confirmed "Remove and
 * clear": no Undo (it deletes more than the shelf row). Resolves true when saved.
 */
export async function removeFromShelf(host: ShelfHost, actions: ShelfActions, id: number, opts: { clearProgress?: boolean; focusUndo?: boolean } = {}): Promise<boolean> {
  const action = `status.remove.${id}`;
  const prev = host.getTitle(id);
  host.setTitle(id, undefined);
  const res = await attempt(actions.remove(id));
  if (!res.ok) {
    host.setTitle(id, prev);
    if (!res.signedIn) host.signInFor(action);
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
  const extras = (res.lost ?? [prev.rating !== null ? "rating" : "", prev.review ? "review" : ""]).filter(Boolean).join(" and ");
  host.toast({
    text: removedText(prev.status) + (extras ? `, with your ${extras}` : ""),
    // Taking a rated / reviewed title off its shelf deletes those too (Undo brings them back): leave more time.
    ms: extras ? 12_000 : undefined,
    focusUndo: opts.focusUndo,
    undo: async () => {
      if (host.getTitle(id)) {
        // Put back on a shelf meanwhile (a click on the bookmark, another menu): that newer choice wins.
        host.toast(null);
        return;
      }
      host.setTitle(id, prev);
      const r = await attempt(actions.restore(id, res.undo, prev));
      if (!r.ok) {
        host.setTitle(id, undefined);
        host.toast({ text: "Couldn’t undo. Please try again." });
        return;
      }
      host.toast(null);
    },
  });
  return true;
}

/** The one-tap toggle's decision: a title on a shelf is removed, anything else goes to Want to watch. */
export const toggleTarget = (cur: ClientTitle | undefined): "add" | "remove" => (cur ? "remove" : "add");

/** Words for the toggle controls (aria-label / tooltip). */
export const toggleLabel = (cur: ClientTitle | undefined): string => (cur ? `Remove from ${SHELF_LABEL[cur.status]}` : `Add to ${SHELF_LABEL.want_to_watch}`);
