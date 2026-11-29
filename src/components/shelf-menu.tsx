"use client";

import { useState, useSyncExternalStore } from "react";
import { SHELF_LABEL, shelvesFor, type Shelf } from "@/lib/shelves";
import { Bookmark, BookmarkFilled, Check, ChevronDown, CircleCheck, CirclePause, Eye, EyeOff, Trash } from "./icons";
import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { FloatingMenu, MENU_ROW } from "./lists/floating-menu";
import { useTitles } from "./titles-provider";

const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

export function ShelfIcon({ status, className = "size-4" }: { status: Shelf | undefined; className?: string }) {
  if (status === "watching") return <Eye className={className} />;
  if (status === "watched") return <CircleCheck className={className} />;
  if (status === "stopped") return <CirclePause className={className} />;
  return status ? <BookmarkFilled className={className} /> : <Bookmark className={className} />;
}

/**
 * The little menu: Want to watch / Watching / Watched / Not interested / Remove (a bottom sheet on phones).
 * "Not interested" is only offered on the movie and show pages (`withNotInterested`), never from a grid card's bookmark.
 */
export function Menu({ id, anchor, align, onClose, withNotInterested = false, withRemove = true, header, label = "Shelf", onMarkNotInterested }: { id: number; anchor: HTMLElement; align: "left" | "right"; onClose: () => void; withNotInterested?: boolean; /** false: no Remove row (the card quick-actions menu). */ withRemove?: boolean; /** The phone sheet's header (the card quick-actions menu: poster, title, year). */ header?: React.ReactNode; label?: string; /** Called when the Not interested row marks the title (not when it un-marks). */ onMarkNotInterested?: () => void }) {
  const t = useTitles()!;
  const cur = t.get(id);
  const [confirm, setConfirm] = useState(false);
  const notInterested = t.isNotInterested(id);

  const hasExtras = !!cur && (cur.rating !== null || !!cur.review);
  // A show with episode check-offs (or one we don't know about: cards): ask whether they go too. 0 = nothing to clear.
  const asksProgress = id < 0 && !!cur && cur.episodes !== 0;
  const removeNow = (clearProgress: boolean) => {
    t.remove(id, { clearProgress });
    onClose();
  };
  const ask = "flex h-11 w-full items-center rounded-[10px] px-3 text-left text-sm font-semibold transition-colors hover:bg-white/[0.08] active:bg-white/[0.1] max-[700px]:h-12 max-[700px]:text-[16px]";
  return (
    <FloatingMenu anchor={anchor} align={align} width={220} label={label} header={header} onClose={onClose}>
      {/* "Stopped watching" is for TV shows only (a show's key is negative, see title-key.ts). */}
      {shelvesFor(id < 0 ? "tv" : "movie").map((s) => (
        <button
          key={s}
          type="button"
          role="menuitemradio"
          aria-checked={cur?.status === s}
          onClick={() => {
            if (cur?.status !== s) t.setStatus(id, s);
            onClose();
          }}
          className={`${MENU_ROW} ${cur?.status === s ? "font-semibold text-fg" : ""}`}
        >
          <ShelfIcon status={s} className="size-4 text-fg-3" />
          <span className="flex-1">{SHELF_LABEL[s]}</span>
          {cur?.status === s && <Check className="size-3.5" />}
        </button>
      ))}
      {withNotInterested && (
        <>
          <div className="my-1 border-t border-line" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={notInterested}
            onClick={() => {
              if (!notInterested) onMarkNotInterested?.();
              t.setNotInterested(id, !notInterested);
              onClose();
            }}
            className={`${MENU_ROW} ${notInterested ? "font-semibold text-fg" : ""}`}
          >
            <EyeOff className="size-4 text-fg-3" />
            <span className="flex-1">Not interested</span>
            {notInterested && <Check className="size-3.5" />}
          </button>
        </>
      )}
      {cur && withRemove && (
        <>
          <div className="my-1 border-t border-line" />
          {confirm ? (
            <div className="px-0 pb-1 pt-1">
              {hasExtras && <p className="mb-1 px-3 text-[13px] leading-snug text-fg-2">This also deletes your rating and review.</p>}
              {asksProgress && <p className="mb-1 px-3 text-[13px] leading-snug text-fg-2">Also clear your episode progress, episode ratings and reviews?</p>}
              {asksProgress ? (
                <>
                  <button type="button" onClick={() => removeNow(true)} className={`${ask} text-[#ff8a8a]`}>
                    Remove and clear
                  </button>
                  <button type="button" onClick={() => removeNow(false)} className={`${ask} text-fg-2 hover:text-fg`}>
                    Remove, keep progress
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => removeNow(false)} className={`${ask} text-[#ff8a8a]`}>
                  Remove
                </button>
              )}
              <button type="button" onClick={() => setConfirm(false)} className={`${ask} font-normal text-fg-2 hover:text-fg`}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (hasExtras || asksProgress) setConfirm(true);
                else removeNow(false);
              }}
              className={`${MENU_ROW} hover:text-[#ff8a8a]`}
            >
              <Trash className="size-4 text-fg-3" />
              Remove
            </button>
          )}
        </>
      )}
    </FloatingMenu>
  );
}

/**
 * The bookmark over a poster (desktop hover only, like the trailer ▶; on touch it lives on the movie page).
 * Not on a shelf: one click = Want to watch. On a shelf: it shows the shelf and a click opens the menu.
 */
export function CardShelfButton({ tmdbId, title, group = "card", className = "right-2 top-2", media = "movie" }: { tmdbId: number; title: string; group?: "card" | "rc"; className?: string; media?: MediaType }) {
  const t = useTitles();
  const key = titleKey(media, tmdbId);
  const isClient = useIsClient();
  const [open, setOpen] = useState<HTMLElement | null>(null);
  if (!t) return null;
  const cur = t.get(key);
  const hover = group === "rc" ? "group-hover/rc:opacity-100" : "group-hover/card:opacity-100";
  return (
    <>
      <button
        type="button"
        aria-haspopup={cur ? "menu" : undefined}
        aria-expanded={cur ? !!open : undefined}
        aria-label={cur ? `${title}: ${SHELF_LABEL[cur.status]}. Change shelf` : `Want to watch ${title}`}
        title={cur ? SHELF_LABEL[cur.status] : "Want to watch"}
        onClick={(e) => {
          if (!cur) t.setStatus(key, "want_to_watch");
          else setOpen(open ? null : e.currentTarget);
        }}
        className={`absolute ${className} z-10 hidden size-9 place-items-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-white/20 focus-visible:opacity-100 ${hover} [@media(hover:hover)_and_(pointer:fine)]:grid ${cur || open ? "opacity-100" : "opacity-0"}`}
      >
        <ShelfIcon status={cur?.status} />
      </button>
      {isClient && open && <Menu id={key} anchor={open} align="right" onClose={() => setOpen(null)} />}
    </>
  );
}

/** Movie page: "Want to watch" (one click); once set it shows the shelf and opens the menu. A chevron beside the unset button opens the menu too. */
export function PageShelfButton({ tmdbId, media = "movie" }: { tmdbId: number; media?: MediaType }) {
  const t = useTitles();
  const key = titleKey(media, tmdbId);
  const isClient = useIsClient();
  const [open, setOpen] = useState<HTMLElement | null>(null);
  if (!t) return null;
  const cur = t.get(key);
  const base = "inline-flex h-11 items-center gap-2 border text-[15px] font-semibold leading-none text-fg transition-colors";
  return (
    <span className="inline-flex max-[700px]:flex max-[700px]:min-w-0">
      {cur ? (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={!!open}
          onClick={(e) => setOpen(open ? null : e.currentTarget)}
          className={`${base} rounded-full border-line-3 bg-white/[0.14] pl-4 pr-3.5 hover:bg-white/[0.2] active:bg-white/[0.2] max-[700px]:min-w-0 max-[700px]:flex-1 max-[700px]:justify-center`}
        >
          <ShelfIcon status={cur.status} />
          {SHELF_LABEL[cur.status]}
          <ChevronDown className="size-3.5 opacity-70" />
        </button>
      ) : (
        <>
          <button type="button" onClick={() => t.setStatus(key, "want_to_watch")} className={`${base} rounded-l-full border-r-0 border-line-3 bg-white/[0.08] pl-4 pr-3.5 hover:bg-white/[0.14] active:bg-white/[0.14] max-[700px]:flex-1 max-[700px]:justify-center`}>
            <Bookmark className="size-4" />
            Want to watch
          </button>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={!!open}
            aria-label="Choose a shelf"
            onClick={(e) => setOpen(open ? null : e.currentTarget)}
            className={`${base} rounded-r-full border-line-3 bg-white/[0.08] px-3 hover:bg-white/[0.14] active:bg-white/[0.14]`}
          >
            <ChevronDown className="size-3.5 opacity-70" />
          </button>
        </>
      )}
      {isClient && open && <Menu id={key} anchor={open} align="left" onClose={() => setOpen(null)} withNotInterested />}
    </span>
  );
}
