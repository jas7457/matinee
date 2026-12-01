"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { setCardMenuOpen } from "@/lib/card-menu";
import { hasExtras as titleHasExtras, toggleLabel } from "@/lib/shelf-flow";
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
 * The full shelf menu: Want to watch / Watching / Watched (/ Stopped watching for a show) / Not interested / Remove (a bottom sheet on phones).
 * Opened by the ⋯ on a grid card (and its phone long-press) and by the ⌄ on the movie and show pages; the card bookmark and the page's main
 * button are one-tap toggles that open nothing, except on a title with a rating or review: there the tap opens this menu already asking "This also
 * deletes your rating and review" (`initialConfirm`). Remove (shown only on a shelf) has an Undo toast.
 */
export function Menu({ id, anchor, align, onClose, withNotInterested = false, withRemove = true, initialConfirm = false, header, label = "Shelf", onMarkNotInterested }: { id: number; anchor: HTMLElement; align: "left" | "right"; onClose: () => void; withNotInterested?: boolean; /** false: no Remove row. */ withRemove?: boolean; /** Open with the Remove confirm already showing (the one-tap toggle on a title that has a rating / review). */ initialConfirm?: boolean; /** The phone sheet's header (the card quick-actions menu: poster, title, year). */ header?: React.ReactNode; label?: string; /** Called when the Not interested row marks the title (not when it un-marks). */ onMarkNotInterested?: () => void }) {
  const t = useTitles()!;
  const cur = t.get(id);
  const [confirm, setConfirm] = useState(initialConfirm);
  const notInterested = t.isNotInterested(id);

  const hasExtras = titleHasExtras(cur);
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
              <button type="button" onClick={() => (initialConfirm ? onClose() : setConfirm(false))} className={`${ask} font-normal text-fg-2 hover:text-fg`}>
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
 * The bookmark over a poster (desktop hover only, like the trailer ▶; on touch it lives on the movie page): a one-tap toggle, no menu.
 * Not on a shelf: a click = Want to watch. On any shelf (it shows which, filled): a click takes it off, with an Undo toast that restores exactly
 * what was there. Everything else (other shelves, Not interested, Remove) is the ⋯ menu beside it (`CardActions`).
 */
export function CardShelfButton({ tmdbId, title, group = "card", className = "right-2 top-2", media = "movie" }: { tmdbId: number; title: string; group?: "card" | "rc"; className?: string; media?: MediaType }) {
  const t = useTitles();
  const key = titleKey(media, tmdbId);
  const [asking, setAsking] = useState<HTMLElement | null>(null);
  const isAsking = !!asking;
  // While the confirm is open the hover preview stays away, as for the ⋯ menu.
  useEffect(() => {
    if (!isAsking) return;
    setCardMenuOpen(true);
    return () => setCardMenuOpen(false);
  }, [isAsking]);
  if (!t) return null;
  const cur = t.get(key);
  const hover = group === "rc" ? "group-hover/rc:opacity-100" : "group-hover/card:opacity-100";
  return (
    <>
      <button
        type="button"
        aria-pressed={!!cur}
        // The name stays the same and `aria-pressed` carries the state; the tooltip says what a tap does, and the shelf is described.
        aria-label={`Save to shelf: ${title}`}
        aria-describedby={cur ? `${descId(key)}` : undefined}
        title={toggleLabel(cur)}
        onClick={(e) => {
          e.stopPropagation();
          // A double-click's second click is not a second toggle.
          if (e.detail > 1) return;
          const button = e.currentTarget;
          t.toggleShelf(key, { focusUndo: e.detail === 0, confirm: () => setAsking(button) });
        }}
        className={`absolute ${className} z-10 hidden size-9 place-items-center rounded-full border backdrop-blur-sm transition-[opacity,transform,background-color] duration-200 hover:scale-105 focus-visible:opacity-100 ${hover} [@media(hover:hover)_and_(pointer:fine)]:grid ${cur ? "border-white bg-white text-[#0b1020] opacity-100 hover:bg-white/85" : "border-white/25 bg-black/55 text-white opacity-0 hover:bg-white/20"}`}
      >
        <ShelfIcon status={cur?.status} />
        {cur && (
          <span id={descId(key)} className="sr-only">
            On {SHELF_LABEL[cur.status]}
          </span>
        )}
      </button>
      {asking && (
        <Menu
          id={key}
          anchor={asking}
          align="right"
          label={`Remove ${title}?`}
          initialConfirm
          withNotInterested
          onClose={() => {
            asking.focus({ preventScroll: true });
            setAsking(null);
          }}
        />
      )}
    </>
  );
}

const descId = (key: number) => `shelf-on-${key}`;

/**
 * Movie / show page: the main button is the same one-tap toggle (not on a shelf: "Want to watch"; on one: it names the shelf, with a check on
 * Want to watch, and a click takes it off with Undo). The ⌄ beside it, always there, opens the full menu: the shelves, Not interested, Remove.
 */
export function PageShelfButton({ tmdbId, media = "movie" }: { tmdbId: number; media?: MediaType }) {
  const t = useTitles();
  const key = titleKey(media, tmdbId);
  const isClient = useIsClient();
  const [open, setOpen] = useState<{ anchor: HTMLElement; confirm: boolean } | null>(null);
  if (!t) return null;
  const cur = t.get(key);
  const base = "inline-flex h-11 items-center gap-2 border text-[15px] font-semibold leading-none text-fg transition-colors";
  return (
    <span className="inline-flex max-[700px]:flex max-[700px]:min-w-0">
      <button
        type="button"
        // The name is the visible text (the shelf, or "Want to watch"); `aria-pressed` says it is on a shelf; the tooltip says what a tap does.
        aria-pressed={!!cur}
        title={toggleLabel(cur)}
        onClick={(e) => {
          // A double-click's second click is not a second toggle.
          if (e.detail > 1) return;
          const anchor = e.currentTarget;
          t.toggleShelf(key, { focusUndo: e.detail === 0, confirm: () => setOpen({ anchor, confirm: true }) });
        }}
        className={`${base} rounded-l-full border-r-0 border-line-3 pl-4 pr-3.5 max-[700px]:min-w-0 max-[700px]:flex-1 max-[700px]:justify-center ${cur ? "bg-white/[0.14] hover:bg-white/[0.2] active:bg-white/[0.2]" : "bg-white/[0.08] hover:bg-white/[0.14] active:bg-white/[0.14]"}`}
      >
        <ShelfIcon status={cur?.status} />
        {cur ? SHELF_LABEL[cur.status] : "Want to watch"}
        {cur?.status === "want_to_watch" && <Check className="size-3.5" />}
      </button>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!open}
        aria-label="Shelves and more"
        title="Shelves and more"
        onClick={(e) => setOpen(open ? null : { anchor: e.currentTarget, confirm: false })}
        className={`${base} rounded-r-full border-line-3 px-3 ${cur ? "bg-white/[0.14] hover:bg-white/[0.2] active:bg-white/[0.2]" : "bg-white/[0.08] hover:bg-white/[0.14] active:bg-white/[0.14]"}`}
      >
        <ChevronDown className="size-3.5 opacity-70" />
      </button>
      {isClient && open && <Menu key={open.confirm ? "confirm" : "menu"} id={key} anchor={open.anchor} align="left" initialConfirm={open.confirm} onClose={() => setOpen(null)} withNotInterested />}
    </span>
  );
}
