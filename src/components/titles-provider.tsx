"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clearShowProgressAction } from "@/app/tv-actions";
import { markNotInterestedAction, rateTitle, removeTitleAction, reviewTitle, setTitleStatus, unmarkNotInterestedAction, type ActionResult } from "@/app/account-actions";
import { isShelfFor, SHELVES, type Shelf } from "@/lib/shelves";
import { requestPushPrompt } from "@/lib/push-prompt";
import { fromTitleKey } from "@/lib/title-key";
import { HoverPreviewHost } from "./hover-preview/host";

export type ReviewVisibility = "private" | "friends" | "public";

/** What the browser knows about one title of the signed-in user. Dates are ISO strings (they cross the server boundary). */
/** Ids here are title keys (see `title-key.ts`): a movie's TMDB id, or the negative of a TV show's. */
export type ClientTitle = {
  status: Shelf;
  /** Quarter stars 1..20. */
  rating: number | null;
  /** Only filled on the movie page. */
  review?: string | null;
  reviewVisibility?: ReviewVisibility;
  reviewCreatedAt?: string | null;
  reviewUpdatedAt?: string | null;
  /** TV: how many episodes the user checked off (filled on the show page; the remove menu asks about clearing them only when there are some). */
  episodes?: number;
};

type Ctx = {
  signedIn: boolean;
  get: (id: number) => ClientTitle | undefined;
  setStatus: (id: number, status: Shelf) => void;
  /** `clearProgress` (a show): also delete the episode watches, season ratings, episode ratings and reviews ("Also clear your episode progress, episode ratings and reviews?"). */
  remove: (id: number, opts?: { clearProgress?: boolean }) => void;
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

/** Pending actions travel through sign-in as `?do=status.watched.123`, `rate.17.123`, `review.0.123`, `ni.on.123` (a TV show's key is negative: `…-123`). */
const PENDING = /^(status|rate|review|ni)\.([a-z0-9_]{1,16})\.(-?\d{1,8})$/;

function signInUrl(action: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("do", action);
  return `/sign-in?next=${encodeURIComponent(url.pathname + url.search)}`;
}

/**
 * The signed-in user's shelves / ratings / reviews for the titles on this page, shared by every control on it (cards, rails, the
 * movie page) so they agree. Optimistic: controls change at once and flip back (with a message) if the server refuses.
 * `initial` comes from the server and resets the state whenever a fresh render brings a new object.
 * Signed out: all controls are still there; using one sends you to sign-in and then back, completing what you clicked.
 */
export function TitlesProvider({ initial, signedIn, notInterested = NO_KEYS, children }: { initial: Record<number, ClientTitle>; signedIn: boolean; /** Title keys the user marked "Not interested" (only the pages that show the marker pass them). */ notInterested?: number[]; children: ReactNode }) {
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
    niKeys = new Set(notInterested);
    setNi({ base: notInterested, keys: niKeys });
  }
  const niLatest = useRef(niKeys);
  useEffect(() => {
    niLatest.current = niKeys;
  });
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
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

  const signInFor = useCallback((action: string) => router.push(signInUrl(action)), [router]);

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
      else setToast({ text: res.error });
      return false;
    },
    [signedIn, patch, signInFor],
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

  /** Mark / unmark "Not interested", optimistically; flips back with a message when the server refuses. */
  const setNotInterested = useCallback(
    async (id: number, on: boolean): Promise<void> => {
      const action = `ni.${on ? "on" : "off"}.${id}`;
      if (!signedIn) return signInFor(action);
      const prev = latest.current[id];
      // The server takes a plain Want to watch entry (no rating, no review) off that shelf; do the same here so the page agrees.
      const leavesWant = on && prev?.status === "want_to_watch" && prev.rating === null && !prev.review;
      patchNi(id, on);
      if (leavesWant) patch(id, undefined);
      let res: Awaited<ReturnType<typeof markNotInterestedAction>>;
      try {
        res = await (on ? markNotInterestedAction(fromTitleKey(id)) : unmarkNotInterestedAction(fromTitleKey(id)));
      } catch {
        res = { ok: false, signedIn: true, error: "Couldn’t save. Please try again." };
      }
      if (!res.ok) {
        patchNi(id, !on);
        if (leavesWant) patch(id, prev);
        if (!res.signedIn) signInFor(action);
        else setToast({ text: res.error });
        return;
      }
      if (!on) {
        setToast(null);
        return;
      }
      const removed = "removedFromWant" in res && res.removedFromWant;
      setToast({
        text: removed ? "Not interested. Removed from Want to watch." : "Not interested. We’ll hide it from discovery.",
        undo: async () => {
          if (removed) {
            // Back on Want to watch: that also clears "Not interested" on the server.
            patchNi(id, false);
            patch(id, prev ?? { status: "want_to_watch", rating: null, review: null });
            const r = await setTitleStatus({ ...fromTitleKey(id), status: "want_to_watch" }).catch(() => null);
            if (!r?.ok) {
              patchNi(id, true);
              patch(id, undefined);
              setToast({ text: "Couldn’t undo. Please try again." });
              return;
            }
          } else {
            patchNi(id, false);
            const r = await unmarkNotInterestedAction(fromTitleKey(id)).catch(() => null);
            if (!r?.ok) {
              patchNi(id, true);
              setToast({ text: "Couldn’t undo. Please try again." });
              return;
            }
          }
          setToast(null);
        },
      });
    },
    [signedIn, signInFor, patch, patchNi],
  );

  const api = useMemo<Ctx>(() => {
    const blank = (status: Shelf): ClientTitle => ({ status, rating: null, review: null });
    const api: Ctx = {
      signedIn,
      get: (id) => titles[id],
      setStatus: (id, status) => {
        // Wanting to watch it again ends "Not interested" (the server does the same).
        if (signedIn && status === "want_to_watch" && niLatest.current.has(id)) patchNi(id, false);
        void mutate(id, `status.${status}.${id}`, (c) => ({ ...(c ?? blank(status)), status }), () => setTitleStatus({ ...fromTitleKey(id), status })).then((saved) => {
          // Saved to Want to watch: a good moment to offer alerts (shown at most once per device, only when push is possible and not yet decided).
          if (saved && status === "want_to_watch") requestPushPrompt(id < 0 ? "want_to_watch_show" : "want_to_watch");
        });
      },
      remove: (id, opts) =>
        void mutate(
          id,
          `status.remove.${id}`,
          () => undefined,
          async () => {
            const r = await removeTitleAction(fromTitleKey(id));
            // The shelf row is gone either way; a failed clear only leaves the (harmless) watches, which come back if the show is re-added.
            if (r.ok && opts?.clearProgress && id < 0) {
              const c = await clearShowProgressAction({ showId: -id }).catch(() => null);
              if (!c?.ok) setToast({ text: "Removed, but we couldn’t clear your episode progress. It comes back if you add the show again." });
            }
            return r;
          },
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
            return t ? { ...base, review: t, reviewVisibility: visibility, reviewCreatedAt: base.reviewCreatedAt ?? now, reviewUpdatedAt: now } : { ...base, review: null, reviewCreatedAt: null, reviewUpdatedAt: null };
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
  }, [signedIn, titles, niKeys, mutate, patch, patchNi, setNotInterested, reviewRequest, signInFor]);

  // Back from sign-in: finish what the visitor clicked, then clean the URL.
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !signedIn) return;
    const url = new URL(window.location.href);
    const m = PENDING.exec(url.searchParams.get("do") ?? "");
    if (!m) return;
    ran.current = true;
    url.searchParams.delete("do");
    window.history.replaceState(null, "", url.pathname + url.search);
    const [, verb, arg, idStr] = m;
    const id = Number(idStr);
    if (verb === "status" && (SHELVES as readonly string[]).includes(arg) && isShelfFor(id < 0 ? "tv" : "movie", arg as Shelf)) api.setStatus(id, arg as Shelf);
    else if (verb === "status" && arg === "remove") api.remove(id);
    else if (verb === "ni" && (arg === "on" || arg === "off")) api.setNotInterested(id, arg === "on");
    else if (verb === "rate" && /^\d+$/.test(arg)) api.rate(id, Number(arg) >= 1 && Number(arg) <= 20 ? Number(arg) : null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the URL (an external system), once
    else if (verb === "review") setReviewRequest({ id, n: 1 });
  }, [signedIn, api]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <TitlesCtx.Provider value={api}>
      {children}
      <HoverPreviewHost />
      {toast && (
        <div role={toast.undo ? "status" : "alert"} className="fixed inset-x-0 bottom-6 z-[80] max-[700px]:bottom-[calc(70px+env(safe-area-inset-bottom))] mx-auto flex w-fit max-w-[calc(100%-32px)] items-center gap-4 rounded-full border border-line-3 bg-pop py-3 pl-5 pr-5 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)]">
          <span className="min-w-0">{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={toast.undo} className="-my-1 -mr-2 shrink-0 rounded-full px-3 py-1 font-semibold text-fg underline-offset-2 transition-colors hover:bg-white/[0.1]">
              Undo
            </button>
          )}
        </div>
      )}
    </TitlesCtx.Provider>
  );
}
