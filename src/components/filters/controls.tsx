"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { SheetHandle, useKeyboardInset, useSheetDrag } from "../sheet";
import { ScrollFade } from "../scroll-fade";
import { lengthLabel, parseLen, parseReleased, releasedLabel, sortsFor, WATCH_TYPES } from "@/lib/movie-filters";
import { SHOW_STATUSES, showSortsFor } from "@/lib/show-filters";
import { langName } from "@/lib/format";
import { pickedLabel, scoresPillLabel, servicesPill } from "@/lib/filter-labels";
import { ChevronDown, Plus, Check, Pin, SortIcon } from "../icons";
import { useSavedViews } from "../use-saved-views";
import { consumePendingFromUrl, parseSaveView, SAVE_VIEW, signInHref } from "@/lib/pending-action";
import { matchesView } from "@/lib/view-params";
import { smartListHref } from "@/lib/smart-list";
import { STUCK_BAR, STUCK_SENTINEL, useStuck } from "../use-stuck";
import type { SavedView } from "@/lib/saved-views";
import { ServiceLogo } from "../service-logo";
import { useFilters } from "../filters-provider";
import { BRAND_ON, brandStyle, tickColor } from "./brand";
import { saveViewReplay } from "./save-replay";
import { SaveSmartListForm } from "./save-smart-list";
import { GenrePop, HowPop, LanguagePop, LengthPop, MoreServices, ReleasedPop, ScoresPop, ServicesPop, SortPop, StatusPop, type MenuName } from "./filter-popovers";

const WIDTH: Record<MenuName, number> = { services: 440, status: 300, more: 500, genre: 420, language: 330, released: 360, length: 320, scores: 420, how: 320, sort: 250, save: 400 };
const LABEL: Record<MenuName, string> = { services: "Services", status: "Status", more: "More services", genre: "Genre", language: "Original language", released: "Released", length: "Length", scores: "Minimum scores", how: "How you watch", sort: "Sort by", save: "New smart list" };
/**
 * Left edge of a popover: under its trigger's left edge, unless that would run off the right of the screen (the "More"
 * tile and the sort pill sit at the right), then its right edge lines up with the trigger's right edge.
 */
function popoverLeft(rect: DOMRect | null, width: number) {
  const vw = window.innerWidth;
  const w = Math.min(width, vw - 20);
  const left = !rect ? 10 : rect.left + w > vw - 10 ? rect.right - w : rect.left;
  return Math.round(Math.min(Math.max(10, left), vw - w - 10));
}
const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

type Open = { name: MenuName; anchor: HTMLElement } | null;

/** "movie" / "movies" / "show" / "shows" for the page's titles. */
const unitOf = (scope: string, n: number) => (scope === "tv" ? (n === 1 ? "show" : "shows") : n === 1 ? "movie" : "movies");

/** Services strip (top of the page) + sticky filter bar + the popovers / bottom sheets they open. */
export function Controls({ below }: { /** Rendered right under the sticky filter bar (the home sections carousel, which runs through the filters). */ below?: ReactNode } = {}) {
  const f = useFilters();
  const [open, setOpen] = useState<Open>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const isClient = useIsClient();
  const dialog = useRef<HTMLDivElement>(null);
  const dragHandle = useSheetDrag(dialog, () => setOpen(null));
  useKeyboardInset(dialog, !!open);
  const saved = useSavedViews(f.views);
  // The smart list whose filters are exactly what the page shows now (its name goes on the pill, with a check in the list).
  const mineCsv = [...f.savedServices].sort().join(",");
  const activeView = saved.views.find((v) => v.scope === f.viewScope && matchesView(f.params, v.params, v.scope, mineCsv)) ?? null;
  const [toast, setToast] = useState<{ text: string; undo?: () => void; href?: string; linkLabel?: string } | null>(null);

  const measure = useCallback((anchor: HTMLElement | null) => setRect(anchor ? anchor.getBoundingClientRect() : null), []);
  const openMenu = useCallback(
    (name: MenuName, anchor: HTMLElement) => {
      setOpen((cur) => (cur?.name === name ? null : { name, anchor }));
      measure(anchor);
    },
    [measure],
  );
  const close = useCallback(() => setOpen(null), []);

  // Back from sign-in after "Save as smart list": open the save form, and clean the URL.
  const returned = useRef(false);
  useEffect(() => {
    if (returned.current || !f.signedIn) return;
    const { handled, anchor } = saveViewReplay(() => consumePendingFromUrl(parseSaveView), (sel) => document.querySelector<HTMLElement>(sel));
    if (!handled) return;
    returned.current = true;
    if (!anchor) return;
    /* eslint-disable react-hooks/set-state-in-effect -- reacting to the URL (an external system), once */
    setOpen({ name: "save", anchor });
    measure(anchor);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [f.signedIn, measure]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  // Keep the popover attached to its trigger while the page scrolls / resizes; Escape closes it and returns focus.
  useEffect(() => {
    if (!open) return;
    const place = () => measure(open.anchor);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        open.anchor.focus();
      }
    };
    // Desktop: a click anywhere else closes it (other triggers handle their own click, so switching menus is one click).
    const outside = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!dialog.current?.contains(t) && !t?.closest("[aria-haspopup]")) setOpen(null);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    document.body.classList.add("overflow-hidden", "min-[701px]:overflow-auto");
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
      window.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
      document.body.classList.remove("overflow-hidden", "min-[701px]:overflow-auto");
    };
  }, [open, measure]);

  return (
    <>
      {f.pending && <div className="skeleton fixed inset-x-0 top-[var(--stick-top)] z-[70] h-0.5" />}
      {f.scope !== "theaters" && !f.compactServices && <ServicesStrip open={open?.name === "more"} onOpenMore={(el) => openMenu("more", el)} />}
      <Toolbar open={open?.name ?? null} onOpen={openMenu} activeView={activeView} pinned={saved.views.filter((v) => v.pinned && v.scope === f.viewScope)} />
      {below}
      {isClient &&
        open &&
        createPortal(
          <>
            {/* Phone: dimmed backdrop for the bottom sheet. */}
            <div onClick={close} className="sheet-backdrop fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)] min-[701px]:hidden" />
            <div
              ref={dialog}
              role="dialog"
              aria-label={LABEL[open.name]}
              style={
                {
                  "--l": `${popoverLeft(rect, WIDTH[open.name])}px`,
                  "--t": `${Math.round((rect?.bottom ?? 0) + 10)}px`,
                  "--w": `${Math.min(WIDTH[open.name], window.innerWidth - 20)}px`,
                  "--mh": `${Math.max(260, window.innerHeight - (rect?.bottom ?? 0) - 26)}px`,
                } as React.CSSProperties
              }
              className="sheet-in fixed z-[60] flex flex-col overflow-hidden rounded-t-[22px] border border-b-0 border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)] max-[700px]:inset-x-0 max-[700px]:bottom-[var(--kb,0px)] max-[700px]:max-h-[min(88dvh,calc(var(--vvh,100dvh)-12px))] min-[701px]:left-[var(--l)] min-[701px]:top-[var(--t)] min-[701px]:max-h-[min(660px,var(--mh))] min-[701px]:w-[var(--w)] min-[701px]:rounded-[20px] min-[701px]:border-b"
            >
              <SheetHandle handle={dragHandle} />
              {open.name === "more" && <MoreServices />}
              {open.name === "services" && <ServicesPop />}
              {open.name === "status" && <StatusPop />}
              {open.name === "genre" && <GenrePop />}
              {open.name === "language" && <LanguagePop />}
              {open.name === "released" && <ReleasedPop />}
              {open.name === "length" && <LengthPop />}
              {open.name === "scores" && <ScoresPop />}
              {open.name === "how" && <HowPop />}
              {open.name === "sort" && <SortPop onPick={close} />}
              {open.name === "save" && (
                <>
                  <div className="flex flex-none items-center justify-between px-[18px] pb-2 pt-4">
                    <b className="text-[17px] font-semibold">New smart list</b>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    <SaveSmartListForm
                      saved={saved}
                      scope={f.viewScope}
                      onCancel={close}
                      onSaved={(v: SavedView) => {
                        close();
                        setToast({ text: `Saved “${v.name}”`, href: smartListHref(v.id), linkLabel: "Open" });
                      }}
                    />
                  </div>
                </>
              )}
              {open.name !== "save" && (
                <button
                  type="button"
                  onClick={close}
                  className="btn btn-primary mx-4 mb-[calc(14px+env(safe-area-inset-bottom))] mt-1.5 h-[50px] text-base min-[701px]:hidden"
                >
                  Show {f.total} {unitOf(f.scope, f.total)}
                </button>
              )}
            </div>
          </>,
          document.body,
        )}
      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-[80] max-[700px]:bottom-[calc(var(--tabbar-h)+12px)] mx-auto flex w-fit max-w-[calc(100%-32px)] items-center gap-4 rounded-full border border-line-3 bg-pop py-2.5 pl-5 pr-3 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)]">
          <span className="min-w-0 truncate">{toast.text}</span>
          {toast.href && (
            <Link href={toast.href} onClick={() => setToast(null)} className="shrink-0 rounded-full px-3 py-1 font-semibold text-fg underline-offset-2 transition-colors hover:bg-white/[0.1]">
              {toast.linkLabel ?? "Open"}
            </Link>
          )}
          {toast.undo && (
            <button type="button" onClick={toast.undo} className="shrink-0 rounded-full px-3 py-1 font-semibold text-fg underline-offset-2 transition-colors hover:bg-white/[0.1]">
              Undo
            </button>
          )}
        </div>
      )}
    </>
  );
}

/* ───────────────────────── services strip ───────────────────────── */

function ServicesStrip({ open, onOpenMore }: { open: boolean; onOpenMore: (el: HTMLElement) => void }) {
  const { options, csv, toggle, set, when, scope } = useFilters();
  const soon = when === "soon";
  const selected = csv("services");
  const featured = options.services.filter((s) => s.isFeatured);
  const others = options.services.filter((s) => !s.isFeatured);
  // A service picked from "More" (or an old link) joins the strip so it's visible and removable.
  const extras = selected.flatMap((k) => (featured.some((s) => s.key === k) ? [] : [options.services.find((s) => s.key === k) ?? { key: k, name: k, logoPath: null, isFeatured: false, brandColor: null, matchCount: 0 }]));
  const tiles = [...featured, ...extras];

  return (
    <section aria-label="My streaming services" className="wrap pb-5 pt-1.5 max-[700px]:pb-4 max-[700px]:pt-0">
      {/* Fixed height, and Clear keeps its slot (invisible, not removed): nothing below jumps when a service is picked. */}
      <div className="mb-2 flex h-8 items-center gap-3 max-[700px]:mb-1.5">
        <h2 className="text-[15px] font-semibold leading-none">My services</h2>
        <p className="text-[13px] text-fg-3 max-[700px]:hidden">
          {selected.length ? (soon ? `${selected.length} selected · ${scope === "tv" ? "their new seasons and premieres" : "their premieres, plus digital releases"}` : `${selected.length} selected · showing ${scope === "tv" ? "shows" : "movies"} on any of them`) : "Tap the ones you pay for"}
        </p>
        <button
          type="button"
          onClick={() => set("services", null)}
          tabIndex={selected.length ? 0 : -1}
          aria-hidden={selected.length === 0}
          className={`-mr-2 ml-auto h-8 rounded-lg px-2 text-[13px] text-fg-2 transition-colors hover:bg-white/[0.08] hover:text-fg ${selected.length ? "" : "invisible"}`}
        >
          Clear
        </button>
      </div>
      <div
        style={{ "--n": Math.max(tiles.length, 1), "--more": tiles.length > 6 ? "56px" : "150px" } as React.CSSProperties}
        className={`no-scrollbar flex gap-2 overflow-x-auto max-[700px]:-mx-4 max-[700px]:px-4 max-[700px]:pb-1.5 max-[700px]:pt-1 min-[701px]:grid min-[701px]:grid-cols-[repeat(var(--n),minmax(0,1fr))_96px] min-[701px]:gap-2 min-[701px]:overflow-visible min-[901px]:gap-3 ${tiles.length > 6 ? "min-[901px]:overflow-x-auto min-[901px]:grid-cols-[repeat(var(--n),minmax(152px,1fr))_var(--more)] min-[901px]:px-1 min-[901px]:pb-2 min-[901px]:pt-1.5" : "min-[901px]:grid-cols-[repeat(var(--n),minmax(0,1fr))_var(--more)]"}`}
      >
        {tiles.map((s) => {
          const on = selected.includes(s.key);
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={on}
              title={s.name}
              onClick={() => toggle("services", selected, s.key)}
              style={brandStyle(s.brandColor)}
              className={`group/svc relative flex shrink-0 items-center gap-[11px] rounded-[18px] border text-left transition-[transform,background-color,border-color,box-shadow,opacity] duration-200 ease-out-soft hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.975] max-[700px]:aspect-square max-[700px]:basis-[calc((100vw-32px-6*8px)/6.4)] max-[700px]:justify-center max-[700px]:p-1.5 min-[701px]:h-[68px] min-[701px]:p-2.5 max-[900px]:min-[701px]:h-auto max-[900px]:min-[701px]:flex-col max-[900px]:min-[701px]:justify-center max-[900px]:min-[701px]:gap-[7px] max-[900px]:min-[701px]:p-2 ${
                on ? BRAND_ON : `border-line bg-s1 shadow-[0_1px_2px_rgb(0_0_0/0.4)] hover:border-line-2 hover:bg-s2 hover:shadow-[0_10px_22px_-8px_rgb(0_0_0/0.7)] ${selected.length ? "opacity-65 hover:opacity-100" : ""}`
              }`}
            >
              <ServiceLogo name={s.name} logoPath={s.logoPath} className="size-11 rounded-xl shadow-[0_4px_10px_rgb(0_0_0/0.45)] transition-transform group-hover/svc:scale-105 max-[700px]:size-full max-[700px]:rounded-[11px]" w="w154" />
              <span className="flex min-w-0 flex-col gap-[3px] max-[900px]:hidden">
                <b className="truncate text-sm font-semibold leading-[1.1]">{s.name}</b>
                <small className={`text-xs leading-none ${on ? "text-fg-2" : "text-fg-3"}`}>{s.matchCount === 0 ? (soon ? "None announced" : `No ${unitOf(scope, 2)}`) : `${s.matchCount} ${unitOf(scope, s.matchCount)}`}</small>
              </span>
              <i style={{ color: tickColor(s.brandColor) }} className={`absolute -right-[7px] -top-[7px] grid size-[22px] place-items-center rounded-full border-2 border-bg bg-[var(--brand)] transition-[transform,opacity] duration-200 ${on ? "scale-100 opacity-100" : "scale-[0.4] opacity-0"} max-[700px]:-right-1.5 max-[700px]:-top-1.5 max-[700px]:size-5`}>
                <Check className="size-3" />
              </i>
            </button>
          );
        })}
        {others.length > 0 && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label="More services"
            onClick={(e) => onOpenMore(e.currentTarget)}
            className={`flex shrink-0 items-center justify-center gap-2.5 rounded-[18px] border border-line-2 px-3.5 py-2.5 transition-colors hover:bg-s1 ${tiles.length > 6 ? "min-[901px]:px-0" : ""} max-[700px]:gap-2 max-[700px]:px-3.5 max-[700px]:pl-2 min-[701px]:h-[68px] max-[900px]:min-[701px]:h-auto ${open ? "bg-s2 border-line-3" : ""}`}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-[11px] border border-line bg-s2 text-fg-2 max-[700px]:size-8">
              <Plus className="size-4" />
            </span>
            <span className={`flex flex-col gap-[3px] text-left max-[900px]:min-[701px]:hidden ${tiles.length > 6 ? "min-[901px]:hidden" : ""}`}>
              <b className="text-sm font-semibold leading-[1.1]">More</b>
              <small className="text-xs leading-none text-fg-3 max-[700px]:hidden">{others.length} services</small>
            </span>
          </button>
        )}
      </div>
    </section>
  );
}

/* ───────────────────────── toolbar ───────────────────────── */

type PillProps = { name: MenuName; open: MenuName | null; onOpen: (n: MenuName, el: HTMLElement) => void; active: boolean; children: ReactNode; /** Spoken value when the children are not plain text (the Services pill shows logos). */ label?: string; className?: string; truncate?: boolean };

/** A pinned smart list: its own pill before "Smart lists"; a tap opens the list's page. The one on screen is inverted like an active filter. */
function PinnedPill({ view, fresh, active }: { view: SavedView; fresh: number; active: boolean }) {
  return (
    <Link
      href={smartListHref(view.id)}
      aria-current={active ? "page" : undefined}
      aria-label={`Smart list: ${view.name}${fresh ? `, ${fresh} new` : ""}`}
      className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3 pr-3.5 text-sm font-medium transition-colors duration-150 ${active ? "bg-fg text-bg hover:bg-fg-2" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
    >
      <Pin className={`size-3 ${active ? "opacity-70" : "text-fg-3"}`} />
      <span className="max-w-[10rem] truncate">{view.name}</span>
      {fresh > 0 && <span className="num grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1.5 text-[11px] font-bold leading-none text-on-accent">{fresh}</span>}
    </Link>
  );
}

/**
 * One filter pill: a single line of text and a chevron, no icon, no label. Active (non-default) pills are inverted
 * (light fill, dark text): "Comedy +1".
 */
function Pill({ name, open, onOpen, active, children, label, className = "", truncate = false }: PillProps) {
  const prefix = LABEL[name];
  const isOpen = open === name;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={`${prefix}: ${label ?? children}`}
      onClick={(e) => onOpen(name, e.currentTarget)}
      className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150 ${
        active ? "bg-fg text-bg hover:bg-fg-2" : isOpen ? "bg-white/[0.14] text-fg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"
      } ${className}`}
    >
      {truncate ? <span className="max-w-[11rem] truncate">{children}</span> : children}
      <ChevronDown className={`size-3 transition-transform duration-200 ${active ? "opacity-70" : "text-fg-3"} ${isOpen ? "rotate-180" : ""}`} />
    </button>
  );
}

function Toolbar({ open, onOpen, activeView, pinned }: { open: MenuName | null; onOpen: (n: MenuName, el: HTMLElement) => void; activeView: SavedView | null; pinned: SavedView[] }) {
  const router = useRouter();
  const { viewFresh, signedIn, hideRatings, smartList, scope, when, options, params, csv, languages, total, reset, anyActive, canSaveDefaults, saveAsDefault, changed, compactServices } = useFilters();
  const servicesLabel = servicesPill(csv("services"), options.services);
  const soon = when === "soon";
  const tv = scope === "tv";
  const maxLen = parseLen(params.len);
  const status = csv("status");
  const genres = csv("genres");
  const types = csv("types");
  const genreNames = genres.map((id) => options.genres.find((g) => String(g.id) === id)?.name ?? id);
  const langIsDefault = languages.length === 1 && languages[0] === "en";
  const langNames = languages.map(langName);
  const scoreMins = (["rt", "pop", "imdb"] as const).some((k) => Number(params[k]) > 0);
  // Review-count minimums count as "changed" only when they differ from MY defaults (not the built-in ones).
  const customTrust = (["critics", "audience", "votes"] as const).some((k) => changed(k));
  const sortKey = params.sort ?? "newest";
  const sortList = tv ? showSortsFor(when, hideRatings) : sortsFor(scope, when, hideRatings);
  const sortLabel = sortKey === "newest" ? (soon ? "Soonest" : "Newest") : (sortList.find((s) => s.key === sortKey)?.label ?? "Newest");
  const typeLabels = types.map((t) => WATCH_TYPES.find((w) => w.key === t)?.label ?? t);

  // Transparent in its normal place (part of the page); a light frosted glass only while stuck to the top (see use-stuck.ts).
  const { sentinel, bar } = useStuck();

  return (
    <>
    <div ref={sentinel} aria-hidden className={STUCK_SENTINEL} />
    <div
      ref={bar}
      className={STUCK_BAR}
    >
      <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
        {/* Phone: the pills scroll sideways under a fade at the right edge; sort stays pinned as a compact icon button (the pills get the room). */}
        <div role="toolbar" aria-label="Filters" className="no-scrollbar -mx-1 -my-1.5 flex min-w-0 items-center gap-2 overflow-x-auto overflow-y-hidden px-1 py-1.5 max-[700px]:flex-1 max-[700px]:pr-7 fade-x">
          <ScrollFade />
          {compactServices && scope !== "theaters" && (
            <Pill name="services" open={open} onOpen={onOpen} active={changed("services")} label={servicesLabel.text}>
              {servicesLabel.all ? (
                "All services"
              ) : (
                <span className="flex items-center gap-1.5">
                  <span className="flex items-center gap-1">
                    {servicesLabel.logos.map((s) => (
                      <ServiceLogo key={s.key} name={s.name} logoPath={s.logoPath} className="size-5 rounded-[6px]" />
                    ))}
                  </span>
                  {servicesLabel.more > 0 && <span className="num text-[13px]">+{servicesLabel.more}</span>}
                </span>
              )}
            </Pill>
          )}
          {pinned.map((v) => (
            <PinnedPill key={v.id} view={v} fresh={viewFresh[v.id] ?? 0} active={activeView?.id === v.id} />
          ))}
          {/* Pill order: Services · Score · Genres · Released · Length · (Status on TV) · Way · Language last. */}
          {!hideRatings && (
            <Pill name="scores" open={open} onOpen={onOpen} active={scoreMins || customTrust}>
              {scoresPillLabel(params, customTrust)}
            </Pill>
          )}
          <Pill name="genre" open={open} onOpen={onOpen} active={genres.length > 0}>
            {pickedLabel(genreNames, "All genres")}
          </Pill>
          {scope !== "theaters" && !soon && (
            <Pill name="released" open={open} onOpen={onOpen} active={changed("released")}>
              {releasedLabel(parseReleased(params.released))}
            </Pill>
          )}
          <Pill name="length" open={open} onOpen={onOpen} active={maxLen !== null}>
            {maxLen === null ? "Any length" : lengthLabel(maxLen)}
          </Pill>
          {tv && (
            <Pill name="status" open={open} onOpen={onOpen} active={status.length === 1}>
              {status.length === 1 ? (SHOW_STATUSES.find((x) => x.key === status[0])?.label ?? "Status") : "Any status"}
            </Pill>
          )}
          {scope !== "theaters" && !(tv && soon) && (
            <Pill name="how" open={open} onOpen={onOpen} active={types.length > 0}>
              {types.length === 0 ? "Any way" : typeLabels.length > 2 ? `${typeLabels[0]} +${typeLabels.length - 1}` : typeLabels.join(", ")}
            </Pill>
          )}
          <Pill name="language" open={open} onOpen={onOpen} active={!langIsDefault}>
            {languages.length === 0 ? "Any language" : languages.length > 2 ? `${langNames[0]} +${languages.length - 1}` : langNames.join(", ")}
          </Pill>
          {/* On a smart list's page, "Revert" in the Edited bar does this. */}
          {anyActive && !smartList && (
            <button type="button" onClick={reset} className="hit press h-9 max-[700px]:h-10 shrink-0 rounded-full px-3 text-sm font-medium text-fg-2 transition-colors hover:text-fg">
              Reset
            </button>
          )}
          {/* Only once the filters differ from the defaults. On a smart list's page, "Save as new…" in the Edited bar does this. */}
          {anyActive && !smartList && (
            <button
              type="button"
              data-save-smart-list=""
              aria-haspopup="dialog"
              aria-expanded={open === "save"}
              onClick={(e) => (signedIn ? onOpen("save", e.currentTarget) : router.push(signInHref(SAVE_VIEW)))}
              className="hit press h-9 max-[700px]:h-10 shrink-0 whitespace-nowrap rounded-full px-3 text-sm font-medium text-fg-2 transition-colors hover:text-fg"
            >
              Save as smart list
            </button>
          )}
          {canSaveDefaults && (
            <button type="button" onClick={saveAsDefault} title="Use these services, language and minimums every time you visit" className="hit press h-9 shrink-0 whitespace-nowrap rounded-full px-3 text-sm font-medium text-fg-2 transition-colors hover:text-fg">
              Save as default
            </button>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap text-sm text-fg-3 max-[700px]:-ml-1">
          <span className="hidden min-[901px]:inline">
            <b className="num font-semibold text-fg-2">{total}</b> {unitOf(scope, total)}
          </span>
          <Pill name="sort" open={open} onOpen={onOpen} active={false} className="max-[700px]:hidden">
            {sortLabel}
          </Pill>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open === "sort"}
            aria-label={`Sort by: ${sortLabel}`}
            title={`Sort by: ${sortLabel}`}
            onClick={(e) => onOpen("sort", e.currentTarget)}
            className={`hit press relative grid size-10 place-items-center rounded-full text-fg transition-colors min-[701px]:hidden ${open === "sort" ? "bg-white/[0.14]" : "bg-white/[0.07]"}`}
          >
            <SortIcon className="size-[18px]" />
            {sortKey !== "newest" && <i aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent ring-2 ring-bg" />}
          </button>
        </div>
      </div>
    </div>
    </>
  );
}
