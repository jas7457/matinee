import type { ClientTitle } from "@/components/titles-provider";

/**
 * The client side of "Not interested" and its tie to Want to watch, with the browser pieces injected (the provider passes state setters and the server
 * actions; tests pass fakes). Everything is optimistic and flips back when the server refuses.
 */
export type NiResult = { ok: true; removedFromWant?: boolean } | { ok: false; signedIn: boolean; error: string };
export type NiHost = {
  getTitle: (id: number) => ClientTitle | undefined;
  /** Show / hide the "Not interested" mark. */
  setNi: (id: number, on: boolean) => void;
  /** Replace (or with undefined remove) the title's shelf entry. */
  setTitle: (id: number, t: ClientTitle | undefined) => void;
  /** Show a toast; answers how to close it (toasts stack, see `toast-stack.ts`). */
  toast: (t: { text: string; undo?: () => Promise<void> }) => (() => void) | void;
  signInFor: (action: string) => void;
};
export type NiActions = {
  mark: (id: number) => Promise<NiResult>;
  unmark: (id: number) => Promise<NiResult>;
  /** Delete the mark and put back what marking took off Want to watch, exactly. */
  undo: (id: number) => Promise<NiResult>;
};

const failed: NiResult = { ok: false, signedIn: true, error: "Couldn’t save. Please try again." };
const attempt = (p: Promise<NiResult>): Promise<NiResult> => p.catch(() => failed);

/** Mark / unmark (signed in). Marking a plain Want to watch entry takes it off that shelf, as the server does; Undo restores it exactly. */
export async function toggleNotInterested(host: NiHost, actions: NiActions, id: number, on: boolean): Promise<void> {
  const action = `ni.${on ? "on" : "off"}.${id}`;
  const prev = host.getTitle(id);
  const leavesWant = on && prev?.status === "want_to_watch" && prev.rating === null && !prev.review;
  host.setNi(id, on);
  if (leavesWant) host.setTitle(id, undefined);
  const res = await attempt(on ? actions.mark(id) : actions.unmark(id));
  if (!res.ok) {
    host.setNi(id, !on);
    if (leavesWant) host.setTitle(id, prev);
    if (!res.signedIn) host.signInFor(action);
    else host.toast({ text: res.error });
    return;
  }
  if (!on) return;
  const removed = !!res.removedFromWant;
  const dismiss = host.toast({
    text: removed ? "Not interested. Removed from Want to watch." : "Not interested. We’ll hide it from discovery.",
    undo: async () => {
      host.setNi(id, false);
      if (removed) host.setTitle(id, prev ?? { status: "want_to_watch", rating: null, review: null });
      const r = await attempt(actions.undo(id));
      if (!r.ok) {
        host.setNi(id, true);
        if (removed) host.setTitle(id, undefined);
        host.toast({ text: "Couldn’t undo. Please try again." });
        return;
      }
      dismiss?.();
    },
  });
}

/**
 * Putting a title on Want to watch ends "Not interested" (the server does the same in the same transaction): hide the mark at once, and bring it
 * back if the write fails. `write` resolves true when saved.
 */
export async function wantToWatchClearsNi(host: Pick<NiHost, "setNi">, id: number, wasNotInterested: boolean, write: () => Promise<boolean>): Promise<boolean> {
  if (wasNotInterested) host.setNi(id, false);
  const ok = await write();
  if (!ok && wasNotInterested) host.setNi(id, true);
  return ok;
}

/** Remember marks learned later (search "Load more"): the union, never a replacement. */
export function mergeNiKeys(current: ReadonlySet<number>, incoming: readonly number[]): Set<number> {
  const next = new Set(current);
  for (const k of incoming) next.add(k);
  return next;
}
