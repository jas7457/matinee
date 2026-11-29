"use client";

import { useEffect, useRef, useState } from "react";
import { attachLongPress } from "@/lib/long-press";
import { setCardMenuOpen } from "@/lib/card-menu";
import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { Close, Ellipsis } from "./icons";
import { Poster } from "./poster";
import { Menu } from "./shelf-menu";
import { useTitles } from "./titles-provider";

/** The card element the actions belong to (PosterCard's article, a carousel tile's li, the search TV card). */
export const CARD_ATTR = "data-card";

/** Presses on these keep their own behaviour: only the card's main link (title / poster / tile) starts a long-press. */
const MAIN_LINK = "h3 a, a[data-preview]";
const ignorePress = (target: EventTarget | null) => {
  const hit = target instanceof Element ? target.closest("a, button") : null;
  return !!hit && !hit.matches(MAIN_LINK);
};

/** Sheet header of a phone's quick-actions menu: a small poster, the title and the year. */
export function CardSheetHeader({ title, year, posterPath, media, onClose }: { title: string; year?: string | null; posterPath: string | null; media: MediaType; onClose: () => void }) {
  return (
    <div className="flex items-center gap-3 px-[18px] pb-2 pt-0.5">
      <div className="aspect-[2/3] w-10 flex-none overflow-hidden rounded-md bg-s2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]">
        <Poster title={title} posterPath={posterPath} size="w185" />
      </div>
      <div className="min-w-0 flex-1">
        <b className="block truncate text-[17px] font-semibold leading-tight">{title}</b>
        <span className="mt-0.5 block truncate text-[13px] text-fg-3">{[media === "tv" ? "TV show" : "Movie", year].filter(Boolean).join(" · ")}</span>
      </div>
      <button type="button" aria-label="Close" onClick={onClose} className="btn btn-circle -mr-2 size-11 flex-none text-fg-2">
        <Close className="size-5" />
      </button>
    </div>
  );
}

/**
 * Quick actions of a grid card (backlog Round 2 #11): Want to watch · Watching · Watched (· Stopped for a show) · Not interested.
 * Desktop (a mouse): a "⋯" in the poster's corner, next to the bookmark, on hover / focus, opening a small popover.
 * Touch: long-press the card (450ms; moving more than 10px or scrolling cancels it) opens the same actions as a bottom sheet with the title as
 * header; a plain tap still opens the page, and the long-press that opened the sheet doesn't.
 * "Not interested" takes the card out of its grid at once (the provider's toast brings Undo; undoing, or the write failing, puts it back);
 * `keepNotInterested` (search, which shows marked titles with a marker; the series block on a movie page) leaves it in place. Renders nothing without a TitlesProvider.
 */
export function CardActions({ tmdbId, media = "movie", title, year, posterPath, keepNotInterested = false, className = "right-[52px] top-2" }: { tmdbId: number; media?: MediaType; title: string; year?: string | null; posterPath: string | null; keepNotInterested?: boolean; className?: string }) {
  const t = useTitles();
  const key = titleKey(media, tmdbId);
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ anchor: HTMLElement; via: "button" | "press" } | null>(null);
  const has = !!t;
  // Marked "Not interested" (here, or by a sign-in replay of that click): gone from the grid. Undo / a refused write unmarks it, which shows it again.
  const hidden = !keepNotInterested && !!t?.isNotInterested(key);

  // The long-press, on the whole card (the page link keeps working for a tap).
  useEffect(() => {
    const card = btn.current?.closest<HTMLElement>(`[${CARD_ATTR}]`);
    if (!has || !card) return;
    return attachLongPress(card, {
      onLongPress: () => setOpen({ anchor: card.querySelector<HTMLElement>(".poster-frame") ?? card, via: "press" }),
      ignore: ignorePress,
      scroller: window,
    });
  }, [has]);

  // Marked "Not interested": the card leaves its grid (Undo, or a refused write, shows it again).
  useEffect(() => {
    // A grid slot that wraps the card with its own footer (list pages) goes with it.
    const card = btn.current?.closest<HTMLElement>("[data-card-slot]") ?? btn.current?.closest<HTMLElement>(`[${CARD_ATTR}]`);
    if (card) card.style.display = hidden ? "none" : "";
  }, [hidden]);

  // While the menu is open the hover preview stays away.
  const isOpen = !!open;
  useEffect(() => {
    if (!isOpen) return;
    setCardMenuOpen(true);
    return () => setCardMenuOpen(false);
  }, [isOpen]);

  const close = () => {
    // Back to the ⋯ it was opened from (the sheet hands focus back to its opener itself).
    if (open?.via === "button") btn.current?.focus({ preventScroll: true });
    setOpen(null);
  };

  if (!t) return null;
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open?.via === "button"}
        aria-label={`More actions for ${title}`}
        title="More actions"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(open ? null : { anchor: e.currentTarget, via: "button" });
        }}
        className={`absolute ${className} z-10 hidden size-9 place-items-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-white/20 focus-visible:opacity-100 group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:grid ${open?.via === "button" ? "opacity-100" : "opacity-0"}`}
      >
        <Ellipsis className="size-[18px]" />
      </button>
      {open && (
        <Menu
          id={key}
          anchor={open.anchor}
          align="right"
          label={`Actions for ${title}`}
          onClose={close}
          withNotInterested
          withRemove={false}
          header={<CardSheetHeader title={title} year={year} posterPath={posterPath} media={media} onClose={close} />}
        />
      )}
    </>
  );
}
