"use client";

import { useEffect, useRef, useState } from "react";
import { focusNextCard, registerCard, setCardMenuOpen } from "@/lib/card-menu";
import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { Close, Ellipsis } from "./icons";
import { Poster } from "./poster";
import { Menu } from "./shelf-menu";
import { useTitles } from "./titles-provider";

/** The card element the actions belong to (PosterCard's article, a carousel tile's li, the search TV card). */
const CARD_ATTR = "data-card";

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
 * Quick actions of a grid card (backlog Round 2 #11): the full menu: Want to watch · Watching · Watched (· Stopped for a show) · Not interested · Remove (on a shelf). The bookmark beside it is the one-tap toggle.
 * Desktop (a mouse): a "⋯" in the poster's corner, next to the bookmark, on hover / focus, opening a small popover.
 * Touch: long-press the card (450ms; moving more than 10px or scrolling cancels it) opens the same actions as a bottom sheet with the title as
 * header; the one delegated listener (`CardLongPressHost`) finds the card, this component only says how its menu opens. A plain tap still
 * opens the page, and the long-press that opened the sheet doesn't.
 * `hideNotInterested`: this card sits in a discovery grid that drops marked titles (the grid does the dropping, see `MovieList` / the carousel /
 * "More like this"), so focus moves to the next card instead of being lost. Everywhere else the card stays and shows its "Not interested" line.
 * Renders nothing without a TitlesProvider.
 */
export function CardActions({ tmdbId, media = "movie", title, year, posterPath, hideNotInterested = false, className = "right-[52px] top-2" }: { tmdbId: number; media?: MediaType; title: string; year?: string | null; posterPath: string | null; hideNotInterested?: boolean; className?: string }) {
  const t = useTitles();
  const key = titleKey(media, tmdbId);
  const btn = useRef<HTMLButtonElement>(null);
  const handedOff = useRef(false);
  const [open, setOpen] = useState<{ anchor: HTMLElement; via: "button" | "press" } | null>(null);
  const has = !!t;

  // The long-press host opens this card's menu, anchored on the poster.
  useEffect(() => {
    const card = btn.current?.closest<HTMLElement>(`[${CARD_ATTR}]`);
    if (!has || !card) return;
    return registerCard(card, () => setOpen({ anchor: card.querySelector<HTMLElement>(".poster-frame") ?? card, via: "press" }));
  }, [has]);

  // While the menu is open the hover preview stays away.
  const isOpen = !!open;
  useEffect(() => {
    if (!isOpen) return;
    setCardMenuOpen(true);
    return () => setCardMenuOpen(false);
  }, [isOpen]);

  const close = () => {
    // Back to the ⋯ it was opened from (the sheet hands focus back to its opener itself), unless the card is leaving its grid.
    if (open?.via === "button" && !handedOff.current) btn.current?.focus({ preventScroll: true });
    handedOff.current = false;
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
          e.stopPropagation();
          setOpen(open ? null : { anchor: e.currentTarget, via: "button" });
        }}
        className={`absolute ${className} z-10 hidden size-9 place-items-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-[opacity,transform,translate,background-color] duration-200 hover:scale-105 hover:bg-white/20 focus-visible:opacity-100 group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:grid ${open?.via === "button" ? "opacity-100" : "opacity-0"}`}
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
          // Marked: the grid drops this card in the same breath, so focus goes to its neighbour now (not to the ⋯ that is about to disappear).
          onMarkNotInterested={() => {
            const card = btn.current?.closest(`[${CARD_ATTR}]`);
            if (hideNotInterested && card) handedOff.current = focusNextCard(card);
          }}
          header={<CardSheetHeader title={title} year={year} posterPath={posterPath} media={media} onClose={close} />}
        />
      )}
    </>
  );
}
