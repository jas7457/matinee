"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { SHELF_LABEL, shelvesFor, type Shelf } from "@/lib/shelves";
import { Bookmark, BookmarkFilled, Check, ChevronDown, CircleCheck, CirclePause, Eye, Trash } from "./icons";
import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { useTitles } from "./titles-provider";

const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

export function ShelfIcon({ status, className = "size-4" }: { status: Shelf | undefined; className?: string }) {
  if (status === "watching") return <Eye className={className} />;
  if (status === "watched") return <CircleCheck className={className} />;
  if (status === "stopped") return <CirclePause className={className} />;
  return status ? <BookmarkFilled className={className} /> : <Bookmark className={className} />;
}

/** The little menu: Want to watch / Watching / Watched / Remove. Portaled and positioned from its button, so rails and cards never clip it. */
export function Menu({ id, anchor, align, onClose }: { id: number; anchor: HTMLElement; align: "left" | "right"; onClose: () => void }) {
  const t = useTitles()!;
  const cur = t.get(id);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [confirm, setConfirm] = useState(false);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = 220;
      const left = align === "right" ? r.right - w : r.left;
      setPos({ top: Math.round(r.bottom + 8), left: Math.round(Math.min(Math.max(10, left), window.innerWidth - w - 10)) });
    };
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [anchor, align]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const el = e.target as Node;
      if (!box.current?.contains(el) && !anchor.contains(el)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        anchor.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key);
    box.current?.querySelector<HTMLElement>("[role=menuitemradio][aria-checked=true], [role=menuitemradio]")?.focus();
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);

  const hasExtras = !!cur && (cur.rating !== null || !!cur.review);
  // A show with episode check-offs (or one we don't know about: cards): ask whether they go too. 0 = nothing to clear.
  const asksProgress = id < 0 && !!cur && cur.episodes !== 0;
  const removeNow = (clearProgress: boolean) => {
    t.remove(id, { clearProgress });
    onClose();
  };
  const row = "flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[15px] transition-colors hover:bg-white/[0.08]";
  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label="Shelf"
      style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}
      className="fixed z-[75] w-[220px] rounded-2xl border border-line-2 bg-pop p-1.5 shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]"
    >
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
          className={`${row} ${cur?.status === s ? "font-semibold text-fg" : "text-fg-2 hover:text-fg"}`}
        >
          <ShelfIcon status={s} className="size-4 text-fg-3" />
          <span className="flex-1">{SHELF_LABEL[s]}</span>
          {cur?.status === s && <Check className="size-3.5" />}
        </button>
      ))}
      {cur && (
        <>
          <div className="my-1 border-t border-line" />
          {confirm ? (
            <div className="px-3 pb-2 pt-1.5">
              {hasExtras && <p className="mb-2 text-[13px] leading-snug text-fg-2">This also deletes your rating and review.</p>}
              {asksProgress && <p className="mb-2 text-[13px] leading-snug text-fg-2">Also clear your episode progress, episode ratings and reviews?</p>}
              <div className="flex flex-col items-start gap-2">
                {asksProgress ? (
                  <>
                    <button type="button" onClick={() => removeNow(true)} className="text-left text-sm font-semibold text-[#ff8a8a] hover:text-[#ffb0b0]">
                      Remove and clear
                    </button>
                    <button type="button" onClick={() => removeNow(false)} className="text-sm font-semibold text-fg-2 hover:text-fg">
                      Remove, keep progress
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => removeNow(false)} className="text-sm font-semibold text-[#ff8a8a] hover:text-[#ffb0b0]">
                    Remove
                  </button>
                )}
                <button type="button" onClick={() => setConfirm(false)} className="text-sm text-fg-2 hover:text-fg">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (hasExtras || asksProgress) setConfirm(true);
                else removeNow(false);
              }}
              className={`${row} text-fg-2 hover:text-[#ff8a8a]`}
            >
              <Trash className="size-4 text-fg-3" />
              Remove
            </button>
          )}
        </>
      )}
    </div>,
    document.body,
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
    <span className="inline-flex">
      {cur ? (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={!!open}
          onClick={(e) => setOpen(open ? null : e.currentTarget)}
          className={`${base} rounded-full border-line-3 bg-white/[0.14] pl-4 pr-3.5 hover:bg-white/[0.2]`}
        >
          <ShelfIcon status={cur.status} />
          {SHELF_LABEL[cur.status]}
          <ChevronDown className="size-3.5 opacity-70" />
        </button>
      ) : (
        <>
          <button type="button" onClick={() => t.setStatus(key, "want_to_watch")} className={`${base} rounded-l-full border-r-0 border-line-3 bg-white/[0.08] pl-4 pr-3.5 hover:bg-white/[0.14]`}>
            <Bookmark className="size-4" />
            Want to watch
          </button>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={!!open}
            aria-label="Choose a shelf"
            onClick={(e) => setOpen(open ? null : e.currentTarget)}
            className={`${base} rounded-r-full border-line-3 bg-white/[0.08] px-2.5 hover:bg-white/[0.14]`}
          >
            <ChevronDown className="size-3.5 opacity-70" />
          </button>
        </>
      )}
      {isClient && open && <Menu id={key} anchor={open} align="left" onClose={() => setOpen(null)} />}
    </span>
  );
}
