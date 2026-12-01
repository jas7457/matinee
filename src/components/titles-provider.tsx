"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clearShowProgressAction } from "@/app/tv-actions";
import { markNotInterestedAction, rateTitle, removeTitleAction, restoreTitleAction, reviewTitle, setTitleStatus, undoNotInterestedAction, unmarkNotInterestedAction, type ActionResult } from "@/app/account-actions";
import { mergeNiKeys, toggleNotInterested, wantToWatchClearsNi, type NiActions, type NiHost } from "@/lib/ni-flow";
import { consumePendingFromUrl, parseTitleAction, signInHref } from "@/lib/pending-action";
import { isShelfFor, SHELVES, type Shelf } from "@/lib/shelves";
import { removeFromShelf, toggleShelf as runToggle, track, type Busy, type ShelfActions, type ShelfHost, type ShelfToast } from "@/lib/shelf-flow";
import { addToast, removeToast, type StackEntry } from "@/lib/toast-stack";
import { requestPushPrompt } from "@/lib/push-prompt";
import { fromTitleKey } from "@/lib/title-key";
import { CardLongPressHost } from "./card-long-press-host";
import { HoverPreviewHost } from "./hover-preview/host";
import { ToastItem } from "./shelf-toasts";

export type ReviewVisibility = "private" | "friends" | "public";

/** What the browser knows about one title of the signed-in user. Dates are ISO strings (they cross the server boundary). */
/** Ids here are title keys (see `title-key.ts`): a movie's TMDB id, or the negative of a TV show's. */
export type ClientTitle = {
  status: Shelf;
  /** Quarter stars 1..20. */
  rating: number | null;
  /** Only filled on the movie page. */
  review?: string | null;
  /** There is a review (cards don't load its text): removing the title would delete it, so the one-tap toggle asks first. */
  hasReview?: boolean;
  reviewVisibility?: ReviewVisibility;
  reviewCreatedAt?: string | null;
  reviewUpdatedAt?: string | null;
  /** TV: how many episodes the user checked off (filled on the show page; the remove menu asks about clearing them only when there are some). */
  episodes?: number;
};

type Ctx = {
  signedIn: boolean;
  /** The signed-in user turned on "Hide ratings" (spoiler-free): no scores or other people's stars anywhere. */
  hideRatings: boolean;
  get: (id: number) => ClientTitle | undefined;
  setStatus: (id: number, status: Shelf) => void;
  /** `clearProgress` (a show): also delete the episode watches, season ratings, episode ratings and reviews ("Also clear your episode progress, episode ratings and reviews?"). */
  remove: (id: number, opts?: { clearProgress?: boolean; focusUndo?: boolean }) => void;
  /**
   * The one-tap toggle (the card bookmark, the page's main shelf button): not on a shelf → Want to watch; on any shelf → taken off it with an **Undo** toast that puts back exactly what was there (a show's episode progress is untouched).
   * A title with a rating or review is never removed by a tap: `confirm` runs instead (open the menu showing its confirm, anchored to the button). A tap while a write for the same title is in flight is ignored.
   * `focusUndo`: it came from the keyboard, so focus moves to Undo.
   */
  toggleShelf: (id: number, opts: { focusUndo?: boolean; confirm: () => void }) => void;
  /** Adopt what the server did to a title (a check-off moved a show to Watching, the episode count changed) without calling it again. */
  sync: (id: number, patch: { status?: Shelf; episodes?: number }) => void;
  rate: (id: number, quarters: number | null) => void;
  /** Resolves true when saved. Empty text deletes the review. */
  review: (id: number, text: string, visibility: ReviewVisibility) => Promise<boolean>;
  /** "Write a review" was clicked (in the rating row, or back from sign-in after clicking it): the review editor of this title should open. `n` makes every click a new request. */
  reviewRequest: { id: number; n: number } | null;
  /** Open the review editor of this title (signed out: sign in first, then it opens). */
  requestReview: (id: number) => void;
  /** "Not interested" (hidden from discovery, still in search): is this title marked? */
  isNotInterested: (id: number) => boolean;
  /** Mark / unmark it (signed out: sign in first). Marking shows an Undo toast; a title on Want to watch leaves that shelf and Undo puts it back. */
  setNotInterested: (id: number, on: boolean) => void;
  /** Learn that these title keys are "Not interested" (search "Load more" brings new cards that may be). */
  knowNotInterested: (keys: number[]) => void;
  /** Where "sign in" goes for a signed-out visitor who clicked something: back here, then do `action`. */
  signInFor: (action: string) => void;
};
const NO_KEYS: number[] = [];
const TitlesCtx = createContext<Ctx | null>(null);
export const useTitles = () => useContext(TitlesCtx);

/**
 * The signed-in user's shelves / ratings / reviews for the titles on this page, shared by every control on it (cards, rails, the
 * movie page) so they agree. Optimistic: controls change at once and flip back (with a message) if the server refuses.
 * `initial` comes from the server and resets the state whenever a fresh render brings a new object.
 * Signed out: all controls are still there; using one sends you to sign-in and then back, completing what you clicked.
 * Pending actions travel through sign-in as `?do=status.watched.123.<nonce>`, `rate.17.123.<nonce>`, `review.0.123.<nonce>`, `ni.on.123.<nonce>` (a TV show's
 * key is negative: `…-123`). They are replayed only when this tab started the sign-in (the nonce, see `src/lib/pending-action.ts`).
 */
export function TitlesProvider({ initial, signedIn, hideRatings = false, notInterested = NO_KEYS, children }: { initial: Record<number, ClientTitle>; signedIn: boolean; /** "Hide ratings" is on for this user (the Seasons section says so; the data itself is left out on the server). */ hideRatings?: boolean; /** Title keys the user marked "Not interested" (only the pages that show the marker pass them). */ notInterested?: number[]; children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState({ base: initial, titles: initial });
  let titles = state.titles;
  if (state.base !== initial) {
    titles = initial;
    setState({ base: initial, titles });
  }
  const [ni, setNi] = useState({ base: notInterested, keys: new Set(notInterested) });
  let niKeys = ni.keys;
  if (ni.base !== notInterested) {
    // A new array from a fresh render: add to what we know (the markers "Load more" brought) instead of forgetting them.
    niKeys = mergeNiKeys(ni.keys, notInterested);
    setNi({ base: notInterested, keys: niKeys });
  }
  const niLatest = useRef(niKeys);
  useEffect(() => {
    niLatest.current = niKeys;
  });
  // The toasts stack (an Undo toast is never replaced by another one, see toast-stack.ts); `toast()` answers how to close the one it showed.
  const [toasts, setToasts] = useState<StackEntry<ShelfToast>[]>([]);
  const toastKey = useRef(0);
  const toast = useCallback((t: ShelfToast) => {
    const key = ++toastKey.current;
    setToasts((s) => addToast(s, { key, toast: t }));
    return () => setToasts((s) => removeToast(s, key));
  }, []);
  // Titles with a shelf write on its way (a double tap must not remove and then re-add).
  const busy = useRef<Busy>(new Set());
  const [reviewRequest, setReviewRequest] = useState<{ id: number; n: number } | null>(null);
  const latest = useRef(titles);
  useEffect(() => {
    latest.current = titles;
  });

  const patch = useCallback((id: number, next: ClientTitle | undefined) => {
    setState((s) => {
      const t = { ...s.titles };
      if (next) t[id] = next;
      else delete t[id];
      latest.current = t;
      return { base: s.base, titles: t };
    });
  }, []);

  const signInFor = useCallback((action: string) => router.push(signInHref(action)), [router]);

  const mutate = useCallback(
    async (id: number, action: string, next: (cur: ClientTitle | undefined) => ClientTitle | undefined, call: () => Promise<ActionResult>): Promise<boolean> => {
      if (!signedIn) {
        signInFor(action);
        return false;
      }
      const prev = latest.current[id];
      patch(id, next(prev));
      let res: ActionResult;
      try {
        res = await call();
      } catch {
        res = { ok: false, signedIn: true, error: "Couldn’t save. Please try again." };
      }
      if (res.ok) return true;
      patch(id, prev);
      if (!res.signedIn) signInFor(action);
      else toast({ text: res.error });
      return false;
    },
    [signedIn, patch, signInFor, toast],
  );

  const patchNi = useCallback((id: number, on: boolean) => {
    setNi((s) => {
      const keys = new Set(s.keys);
      if (on) keys.add(id);
      else keys.delete(id);
      niLatest.current = keys;
      return { base: s.base, keys };
    });
  }, []);

  /** Mark / unmark "Not interested", optimistically; flips back with a message when the server refuses (the flow lives in `ni-flow.ts`, tested). */
  const niHost = useMemo<NiHost>(() => ({ getTitle: (id) => latest.current[id], setNi: patchNi, setTitle: patch, toast, signInFor }), [patchNi, patch, signInFor, toast]);
  const niActions = useMemo<NiActions>(
    () => ({
      mark: (id) => markNotInterestedAction(fromTitleKey(id)),
      unmark: (id) => unmarkNotInterestedAction(fromTitleKey(id)),
      undo: (id) => undoNotInterestedAction(fromTitleKey(id)),
    }),
    [],
  );
  const setNotInterested = useCallback(
    async (id: number, on: boolean): Promise<void> => {
      if (!signedIn) return signInFor(`ni.${on ? "on" : "off"}.${id}`);
      await toggleNotInterested(niHost, niActions, id, on);
    },
    [signedIn, signInFor, niHost, niActions],
  );

  /** Take a title off its shelf (one-tap toggle and the menus' Remove), optimistically, with an Undo that restores the exact row (the flow lives in `shelf-flow.ts`, tested). */
  const shelfHost = useMemo<ShelfHost>(() => ({ getTitle: (id) => latest.current[id], setTitle: patch, toast, signInFor }), [patch, signInFor, toast]);
  const shelfActions = useMemo<ShelfActions>(
    () => ({
      remove: (id, o) => removeTitleAction({ ...fromTitleKey(id), ...(o?.onlyIfBare ? { onlyIfBare: true } : {}) }),
      // An Undo in flight also counts as a write for that title (a tap meanwhile is ignored).
      restore: (id, undo, prev) => track(busy.current, id, undo ? restoreTitleAction({ undo }) : setTitleStatus({ ...fromTitleKey(id), status: prev.status })),
      clearProgress: async (id) => (await clearShowProgressAction({ showId: -id })).ok,
    }),
    [],
  );

  const api = useMemo<Ctx>(() => {
    const blank = (status: Shelf): ClientTitle => ({ status, rating: null, review: null });
    const putOnShelf = async (id: number, status: Shelf): Promise<void> => {
      // Wanting to watch it again ends "Not interested" (the server does the same); the mark comes back if the write fails.
      const wasNi = signedIn && status === "want_to_watch" && niLatest.current.has(id);
      const saved = await wantToWatchClearsNi({ setNi: patchNi }, id, wasNi, () => mutate(id, `status.${status}.${id}`, (c) => ({ ...(c ?? blank(status)), status }), () => setTitleStatus({ ...fromTitleKey(id), status })));
      // Saved to Want to watch: a good moment to offer alerts (shown at most once per device, only when push is possible and not yet decided).
      if (saved && status === "want_to_watch") requestPushPrompt(id < 0 ? "want_to_watch_show" : "want_to_watch");
    };
    const api: Ctx = {
      signedIn,
      hideRatings,
      get: (id) => titles[id],
      setStatus: (id, status) => void track(busy.current, id, putOnShelf(id, status)),
      remove: (id, opts) => {
        if (!signedIn) return signInFor(`status.remove.${id}`);
        // A write for this title is still on its way (a toggle, an Undo): wait for it like the toggles do.
        if (busy.current.has(id)) return;
        void track(busy.current, id, removeFromShelf(shelfHost, shelfActions, id, opts));
      },
      toggleShelf: (id, opts) =>
        runToggle(
          {
            busy: busy.current,
            get: (k) => latest.current[k],
            add: (k) => putOnShelf(k, "want_to_watch"),
            remove: (k, o) => removeFromShelf(shelfHost, shelfActions, k, o),
          },
          id,
          opts,
        ),
      sync: (id, change) => {
        const cur = latest.current[id];
        const status = change.status ?? cur?.status;
        if (status) patch(id, { ...(cur ?? blank(status)), status, ...(change.episodes !== undefined ? { episodes: change.episodes } : {}) });
      },
      rate: (id, q) =>
        void mutate(id, q === null ? `rate.0.${id}` : `rate.${q}.${id}`, (c) => (c ? { ...c, rating: q } : q === null ? undefined : { ...blank("watched"), rating: q }), () => rateTitle({ ...fromTitleKey(id), rating: q })),
      review: (id, text, visibility) => {
        const t = text.trim();
        const now = new Date().toISOString();
        return mutate(
          id,
          `review.0.${id}`,
          (c) => {
            const base = c ?? blank("watched");
            return t ? { ...base, review: t, hasReview: true, reviewVisibility: visibility, reviewCreatedAt: base.reviewCreatedAt ?? now, reviewUpdatedAt: now } : { ...base, review: null, hasReview: false, reviewCreatedAt: null, reviewUpdatedAt: null };
          },
          () => reviewTitle({ ...fromTitleKey(id), text, visibility }),
        );
      },
      reviewRequest,
      requestReview: (id) => (signedIn ? setReviewRequest((r) => ({ id, n: (r?.n ?? 0) + 1 })) : signInFor(`review.0.${id}`)),
      isNotInterested: (id) => niKeys.has(id),
      knowNotInterested: (keys) => {
        if (keys.length === 0) return;
        setNi((s) => {
          const next = new Set([...s.keys, ...keys]);
          niLatest.current = next;
          return { base: s.base, keys: next };
        });
      },
      setNotInterested: (id, on) => void setNotInterested(id, on),
      signInFor,
    };
    return api;
  }, [signedIn, hideRatings, titles, niKeys, mutate, patch, patchNi, setNotInterested, reviewRequest, signInFor, shelfHost, shelfActions]);

  // Back from sign-in: finish what the visitor clicked (only if this tab started the sign-in, see pending-action.ts), then clean the URL.
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !signedIn) return;
    const { ours, action } = consumePendingFromUrl(parseTitleAction);
    if (!ours) return;
    ran.current = true;
    if (!action) return;
    const { verb, arg, id } = action;
    if (verb === "status" && (SHELVES as readonly string[]).includes(arg) && isShelfFor(id < 0 ? "tv" : "movie", arg as Shelf)) api.setStatus(id, arg as Shelf);
    else if (verb === "status" && arg === "remove") api.remove(id);
    else if (verb === "ni" && (arg === "on" || arg === "off")) api.setNotInterested(id, arg === "on");
    else if (verb === "rate" && /^\d+$/.test(arg)) api.rate(id, Number(arg) >= 1 && Number(arg) <= 20 ? Number(arg) : null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the URL (an external system), once
    else if (verb === "review") setReviewRequest({ id, n: 1 });
  }, [signedIn, api]);

  return (
    <TitlesCtx.Provider value={api}>
      {children}
      <HoverPreviewHost />
      <CardLongPressHost />
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[80] mx-auto flex w-fit max-w-[calc(100%-32px)] flex-col items-center gap-2 max-[700px]:bottom-[calc(var(--tabbar-h)+12px)]">
          {toasts.map((e) => (
            <ToastItem key={e.key} toast={e.toast} onClose={() => setToasts((s) => removeToast(s, e.key))} />
          ))}
        </div>
      )}
    </TitlesCtx.Provider>
  );
}
