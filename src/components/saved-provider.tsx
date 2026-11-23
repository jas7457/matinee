"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { setSaved } from "@/app/account-actions";
import { Bookmark, BookmarkFilled } from "./icons";
import { signInHref } from "./account/sign-in-link";

type Ctx = { signedIn: boolean; saved: Set<number>; toggle: (id: number) => void };
const SavedCtx = createContext<Ctx | null>(null);

/**
 * Which movies the signed-in user has saved, shared by every bookmark on the page (cards, rails, the movie page) so they
 * agree with each other. Optimistic: the bookmark flips at once; if the server refuses it flips back.
 * `ids` comes from the server and resets the state whenever a fresh render brings a new list.
 * Without a provider (accounts not configured) bookmarks aren't shown.
 */
export function SavedProvider({ ids, signedIn, children }: { ids: number[]; signedIn: boolean; children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState({ base: ids, saved: new Set(ids) });
  let saved = state.saved;
  if (state.base !== ids) {
    saved = new Set(ids);
    setState({ base: ids, saved });
  }

  const toggle = useCallback(
    (id: number) => {
      if (!signedIn) {
        router.push(signInHref());
        return;
      }
      const on = !saved.has(id);
      const apply = (v: boolean) =>
        setState((s) => {
          const next = new Set(s.saved);
          if (v) next.add(id);
          else next.delete(id);
          return { base: s.base, saved: next };
        });
      apply(on);
      setSaved(id, on)
        .then((r) => {
          if (!r.signedIn) {
            apply(!on);
            router.push(signInHref());
          }
        })
        .catch(() => apply(!on));
    },
    [signedIn, saved, router],
  );

  const value = useMemo(() => ({ signedIn, saved, toggle }), [signedIn, saved, toggle]);
  return <SavedCtx.Provider value={value}>{children}</SavedCtx.Provider>;
}

export const useSaved = () => useContext(SavedCtx);

/** The bookmark over a poster. Mouse devices only (like the trailer ▶): on touch screens it's only on the movie page. */
const HOVER = { card: "group-hover/card:opacity-100", rc: "group-hover/rc:opacity-100" } as const;
export function SaveCardButton({ tmdbId, title, group = "card", className = "right-2 top-2" }: { tmdbId: number; title: string; group?: keyof typeof HOVER; className?: string }) {
  const ctx = useSaved();
  if (!ctx) return null;
  const on = ctx.saved.has(tmdbId);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `Remove ${title} from watchlist` : `Save ${title} to watchlist`}
      title={on ? "On your watchlist" : "Save to watchlist"}
      onClick={() => ctx.toggle(tmdbId)}
      className={`absolute ${className} z-10 hidden size-9 place-items-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-white/20 focus-visible:opacity-100 ${HOVER[group]} [@media(hover:hover)_and_(pointer:fine)]:grid ${on ? "opacity-100" : "opacity-0"}`}
    >
      {on ? <BookmarkFilled className="size-4" /> : <Bookmark className="size-4" />}
    </button>
  );
}

/** Movie page: a secondary text action next to Watch trailer / IMDb. */
export function SavePageButton({ tmdbId }: { tmdbId: number }) {
  const ctx = useSaved();
  if (!ctx) return null;
  const on = ctx.saved.has(tmdbId);
  return (
    <button type="button" aria-pressed={on} onClick={() => ctx.toggle(tmdbId)} className="btn btn-text">
      {on ? <BookmarkFilled className="size-4" /> : <Bookmark className="size-4" />}
      {on ? "On your watchlist" : "Add to watchlist"}
    </button>
  );
}
