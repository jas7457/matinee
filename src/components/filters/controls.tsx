"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { sortsFor, WATCH_TYPES } from "@/lib/movie-filters";
import { langName } from "@/lib/format";
import { pickedLabel, scoresPillLabel } from "@/lib/filter-labels";
import { ChevronDown, Plus, Check } from "../icons";
import { ServiceLogo } from "../service-logo";
import { THRESHOLD_DEFAULTS, useFilters } from "../filters-provider";
import { BRAND_ON, brandStyle, tickColor } from "./brand";
import { GenrePop, HowPop, LanguagePop, MoreServices, ScoresPop, SortPop, type MenuName } from "./filter-popovers";

const WIDTH: Record<MenuName, number> = { more: 500, genre: 420, language: 330, scores: 420, how: 320, sort: 250 };
const LABEL: Record<MenuName, string> = { more: "More services", genre: "Genre", language: "Original language", scores: "Minimum scores", how: "How you watch", sort: "Sort by" };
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

/** Services strip (top of the page) + sticky filter bar + the popovers / bottom sheets they open. */
export function Controls() {
  const f = useFilters();
  const [open, setOpen] = useState<Open>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const isClient = useIsClient();
  const dialog = useRef<HTMLDivElement>(null);

  const measure = useCallback((anchor: HTMLElement | null) => setRect(anchor ? anchor.getBoundingClientRect() : null), []);
  const openMenu = useCallback(
    (name: MenuName, anchor: HTMLElement) => {
      setOpen((cur) => (cur?.name === name ? null : { name, anchor }));
      measure(anchor);
    },
    [measure],
  );
  const close = useCallback(() => setOpen(null), []);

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
      {f.pending && <div className="skeleton fixed inset-x-0 top-0 z-[70] h-0.5" />}
      {f.scope === "home" && <ServicesStrip open={open?.name === "more"} onOpenMore={(el) => openMenu("more", el)} />}
      <Toolbar open={open?.name ?? null} onOpen={openMenu} />
      {isClient &&
        open &&
        createPortal(
          <>
            {/* Phone: dimmed backdrop for the bottom sheet. */}
            <div onClick={close} className="fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)] min-[701px]:hidden" />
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
              className="fixed z-[60] flex flex-col overflow-hidden rounded-t-[22px] border border-b-0 border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)] max-[700px]:inset-x-0 max-[700px]:bottom-0 max-[700px]:max-h-[86vh] min-[701px]:left-[var(--l)] min-[701px]:top-[var(--t)] min-[701px]:max-h-[min(660px,var(--mh))] min-[701px]:w-[var(--w)] min-[701px]:rounded-[20px] min-[701px]:border-b"
            >
              <div className="mx-auto mt-2.5 h-1 w-[38px] flex-none rounded-full bg-line-3 min-[701px]:hidden" />
              {open.name === "more" && <MoreServices />}
              {open.name === "genre" && <GenrePop />}
              {open.name === "language" && <LanguagePop />}
              {open.name === "scores" && <ScoresPop />}
              {open.name === "how" && <HowPop />}
              {open.name === "sort" && <SortPop onPick={close} />}
              <button
                type="button"
                onClick={close}
                className="btn btn-primary mx-4 mb-[18px] mt-1.5 h-[50px] text-base min-[701px]:hidden"
              >
                Show {f.total} {f.total === 1 ? "movie" : "movies"}
              </button>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

/* ───────────────────────── services strip ───────────────────────── */

function ServicesStrip({ open, onOpenMore }: { open: boolean; onOpenMore: (el: HTMLElement) => void }) {
  const { options, csv, toggle, set } = useFilters();
  const selected = csv("services");
  const featured = options.services.filter((s) => s.isFeatured);
  const others = options.services.filter((s) => !s.isFeatured);
  // A service picked from "More" (or an old link) joins the strip so it's visible and removable.
  const extras = selected.flatMap((k) => (featured.some((s) => s.key === k) ? [] : [options.services.find((s) => s.key === k) ?? { key: k, name: k, logoPath: null, isFeatured: false, brandColor: null, movieCount: 0, matchCount: 0 }]));
  const tiles = [...featured, ...extras];

  return (
    <section aria-label="My streaming services" className="wrap pb-5 pt-1.5 max-[700px]:pb-4 max-[700px]:pt-0">
      {/* Fixed height, and Clear keeps its slot (invisible, not removed): nothing below jumps when a service is picked. */}
      <div className="mb-2 flex h-8 items-center gap-3 max-[700px]:mb-1.5">
        <h2 className="text-[15px] font-semibold leading-none">My services</h2>
        <p className="text-[13px] text-fg-3 max-[700px]:hidden">
          {selected.length ? `${selected.length} selected · showing movies on any of them` : "Tap the ones you pay for"}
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
                <small className={`text-xs leading-none ${on ? "text-fg-2" : "text-fg-3"}`}>{s.matchCount === 0 ? "No movies" : `${s.matchCount} ${s.matchCount === 1 ? "movie" : "movies"}`}</small>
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

type PillProps = { name: MenuName; open: MenuName | null; onOpen: (n: MenuName, el: HTMLElement) => void; active: boolean; children: string; className?: string };

/**
 * One filter pill: a single line of text and a chevron, no icon, no label. Active (non-default) pills are inverted
 * (light fill, dark text): "Comedy +1".
 */
function Pill({ name, open, onOpen, active, children, className = "" }: PillProps) {
  const prefix = LABEL[name];
  const isOpen = open === name;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={`${prefix}: ${children}`}
      onClick={(e) => onOpen(name, e.currentTarget)}
      className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150 ${
        active ? "bg-fg text-bg hover:bg-fg-2" : isOpen ? "bg-white/[0.14] text-fg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"
      } ${className}`}
    >
      {children}
      <ChevronDown className={`size-3 transition-transform duration-200 ${active ? "opacity-70" : "text-fg-3"} ${isOpen ? "rotate-180" : ""}`} />
    </button>
  );
}

function Toolbar({ open, onOpen }: { open: MenuName | null; onOpen: (n: MenuName, el: HTMLElement) => void }) {
  const { scope, options, params, csv, languages, total, otherLanguages, set, reset, anyActive, canSaveDefaults, saveAsDefault } = useFilters();
  const genres = csv("genres");
  const types = csv("types");
  const genreNames = genres.map((id) => options.genres.find((g) => String(g.id) === id)?.name ?? id);
  const langIsDefault = languages.length === 1 && languages[0] === "en";
  const langNames = languages.map(langName);
  const scoreMins = (["rt", "pop", "imdb"] as const).some((k) => Number(params[k]) > 0);
  const customTrust = (["critics", "audience", "votes"] as const).some((k) => params[k] !== undefined && Number(params[k]) !== THRESHOLD_DEFAULTS[k]);
  const sortKey = params.sort ?? "newest";
  const sortLabel = sortKey === "newest" ? "Newest" : (sortsFor(scope).find((s) => s.key === sortKey)?.label ?? "Newest");
  const typeLabels = types.map((t) => WATCH_TYPES.find((w) => w.key === t)?.label ?? t);

  const hint = otherLanguages > 0 && languages.length > 0;
  return (
    <div className="sticky top-0 z-40 border-b border-line bg-[rgb(9_13_32/0.72)] backdrop-blur-[20px] backdrop-saturate-[1.8]">
      <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
        {/* Phone: the pills scroll sideways under a fade at the right edge; sort stays pinned. */}
        <div role="toolbar" aria-label="Filters" className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto max-[700px]:flex-1 max-[700px]:pr-7 max-[700px]:[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]">
          <Pill name="genre" open={open} onOpen={onOpen} active={genres.length > 0}>
            {pickedLabel(genreNames, "All genres")}
          </Pill>
          <Pill name="language" open={open} onOpen={onOpen} active={!langIsDefault}>
            {languages.length === 0 ? "Any language" : languages.length > 2 ? `${langNames[0]} +${languages.length - 1}` : langNames.join(", ")}
          </Pill>
          <Pill name="scores" open={open} onOpen={onOpen} active={scoreMins || customTrust}>
            {scoresPillLabel(params, customTrust)}
          </Pill>
          {scope === "home" && (
            <Pill name="how" open={open} onOpen={onOpen} active={types.length > 0}>
              {types.length === 0 ? "Any way" : typeLabels.length > 2 ? `${typeLabels[0]} +${typeLabels.length - 1}` : typeLabels.join(", ")}
            </Pill>
          )}
          {anyActive && (
            <button type="button" onClick={reset} className="h-9 shrink-0 rounded-full px-3 text-sm font-medium text-fg-2 transition-colors hover:text-fg">
              Reset
            </button>
          )}
          {canSaveDefaults && (
            <button type="button" onClick={saveAsDefault} title="Use these services, language and minimums every time you visit" className="h-9 shrink-0 whitespace-nowrap rounded-full px-3 text-sm font-medium text-fg-2 transition-colors hover:text-fg">
              Save as default
            </button>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap text-sm text-fg-3">
          <span className="hidden items-center gap-3.5 min-[901px]:flex">
            <span>
              <b className="num font-semibold text-fg-2">{total}</b> {total === 1 ? "movie" : "movies"}
            </span>
            {hint && (
              <button type="button" onClick={() => set("lang", "all")} className="underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg hover:decoration-accent">
                +{otherLanguages} in other languages
              </button>
            )}
          </span>
          <Pill name="sort" open={open} onOpen={onOpen} active={false}>
            {sortLabel}
          </Pill>
        </div>
      </div>
    </div>
  );
}
