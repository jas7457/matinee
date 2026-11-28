"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clearShowProgressAction } from "@/app/tv-actions";
import { rateTitle, removeTitleAction, reviewTitle, setTitleStatus, type ActionResult } from "@/app/account-actions";
import { withoutLabParams } from "@/lib/backdrop-lab";
import { isShelfFor, SHELVES, type Shelf } from "@/lib/shelves";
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
  /** Where "sign in" goes for a signed-out visitor who clicked something: back here, then do `action`. */
  signInFor: (action: string) => void;
};
const TitlesCtx = createContext<Ctx | null>(null);
export const useTitles = () => useContext(TitlesCtx);

/** Pending actions travel through sign-in as `?do=status.watched.123`, `rate.17.123`, `review.0.123` (a TV show's key is negative: `…-123`). */
const PENDING = /^(status|rate|review)\.([a-z0-9_]{1,16})\.(-?\d{1,8})$/;

function signInUrl(action: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("do", action);
  return `/sign-in?next=${encodeURIComponent(withoutLabParams(url.pathname + url.search))}`;
}

/**
 * The signed-in user's shelves / ratings / reviews for the titles on this page, shared by every control on it (cards, rails, the
 * movie page) so they agree. Optimistic: controls change at once and flip back (with a message) if the server refuses.
 * `initial` comes from the server and resets the state whenever a fresh render brings a new object.
 * Signed out: all controls are still there; using one sends you to sign-in and then back, completing what you clicked.
 */
export function TitlesProvider({ initial, signedIn, children }: { initial: Record<number, ClientTitle>; signedIn: boolean; children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState({ base: initial, titles: initial });
  let titles = state.titles;
  if (state.base !== initial) {
    titles = initial;
    setState({ base: initial, titles });
  }
  const [toast, setToast] = useState<string | null>(null);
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
      else setToast(res.error);
      return false;
    },
    [signedIn, patch, signInFor],
  );

  const api = useMemo<Ctx>(() => {
    const blank = (status: Shelf): ClientTitle => ({ status, rating: null, review: null });
    const api: Ctx = {
      signedIn,
      get: (id) => titles[id],
      setStatus: (id, status) => void mutate(id, `status.${status}.${id}`, (c) => ({ ...(c ?? blank(status)), status }), () => setTitleStatus({ ...fromTitleKey(id), status })),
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
              if (!c?.ok) setToast("Removed, but we couldn’t clear your episode progress. It comes back if you add the show again.");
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
      signInFor,
    };
    return api;
  }, [signedIn, titles, mutate, patch, reviewRequest, signInFor]);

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
    else if (verb === "rate" && /^\d+$/.test(arg)) api.rate(id, Number(arg) >= 1 && Number(arg) <= 20 ? Number(arg) : null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the URL (an external system), once
    else if (verb === "review") setReviewRequest({ id, n: 1 });
  }, [signedIn, api]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <TitlesCtx.Provider value={api}>
      {children}
      <HoverPreviewHost />
      {toast && (
        <div role="alert" className="fixed inset-x-0 bottom-6 z-[80] max-[700px]:bottom-[calc(70px+env(safe-area-inset-bottom))] mx-auto w-fit max-w-[calc(100%-32px)] rounded-full border border-line-3 bg-pop px-5 py-3 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)]">
          {toast}
        </div>
      )}
    </TitlesCtx.Provider>
  );
}
