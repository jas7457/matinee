"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { SORTS, WATCH_TYPES } from "@/lib/movie-filters";
import { langName } from "@/lib/format";
import { ChevronDown, GenreIcon, Globe, Plus, Reset, Check, Sliders, SortIcon } from "../icons";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "../score-icons";
import { ServiceLogo } from "../service-logo";
import { THRESHOLD_DEFAULTS, useFilters } from "../filters-provider";
import { BRAND_ON, brandStyle, tickColor } from "./brand";
import { GenrePop, HowPop, LanguagePop, MoreServices, ScoresPop, SortPop, type MenuName } from "./filter-popovers";

const WIDTH: Record<MenuName, number> = { more: 500, genre: 420, language: 330, scores: 420, how: 320, sort: 250 };
const LABEL: Record<MenuName, string> = { more: "More services", genre: "Genre", language: "Original language", scores: "Minimum scores", how: "How you watch", sort: "Sort by" };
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
      <ServicesStrip open={open?.name === "more"} onOpenMore={(el) => openMenu("more", el)} />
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
                  "--l": `${Math.round(Math.min(Math.max(10, rect?.left ?? 10), window.innerWidth - Math.min(WIDTH[open.name], window.innerWidth - 20) - 10))}px`,
                  "--t": `${Math.round((rect?.bottom ?? 0) + 10)}px`,
                  "--w": `${Math.min(WIDTH[open.name], window.innerWidth - 20)}px`,
                  "--mh": `${Math.max(260, window.innerHeight - (rect?.bottom ?? 0) - 26)}px`,
                } as React.CSSProperties
              }
              className="fixed z-[60] flex flex-col overflow-hidden rounded-t-[22px] border border-b-0 border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5),inset_0_1px_0_rgb(255_255_255/0.06)] max-[700px]:inset-x-0 max-[700px]:bottom-0 max-[700px]:max-h-[86vh] min-[701px]:left-[var(--l)] min-[701px]:top-[var(--t)] min-[701px]:max-h-[min(660px,var(--mh))] min-[701px]:w-[var(--w)] min-[701px]:rounded-[20px] min-[701px]:border-b"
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
                className="mx-4 mb-[18px] mt-1.5 flex h-[52px] flex-none items-center justify-center rounded-2xl bg-accent text-base font-semibold text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.28)] active:brightness-90 min-[701px]:hidden"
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
      <div className="mb-3 flex items-baseline gap-3 max-[700px]:mb-2.5">
        <h2 className="text-[15px] font-semibold leading-none">My services</h2>
        <p className="text-[13px] text-fg-3 max-[700px]:hidden">
          {selected.length ? `${selected.length} selected · showing movies on any of them` : "Tap the ones you pay for"}
        </p>
        {selected.length > 0 && (
          <button type="button" onClick={() => set("services", null)} className="-mr-2 ml-auto rounded-lg px-2 py-1 text-[13px] text-fg-2 transition-colors hover:bg-s2 hover:text-fg">
            Clear
          </button>
        )}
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
                on ? BRAND_ON : `border-line bg-s1 shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_1px_2px_rgb(0_0_0/0.4)] hover:border-line-2 hover:bg-s2 hover:shadow-[0_10px_22px_-8px_rgb(0_0_0/0.7)] ${selected.length ? "opacity-65 hover:opacity-100" : ""}`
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

type SegProps = { name: MenuName; open: MenuName | null; onOpen: (n: MenuName, el: HTMLElement) => void; icon: React.ReactNode; label: string; active: boolean; children: React.ReactNode; className?: string };

/**
 * One control of the filter bar: a small label over its current value, with a chevron.
 * Active (non-default) controls get an accent bar on top and an accent icon.
 */
function Seg({ name, open, onOpen, icon, label, active, children, className = "" }: SegProps) {
  const isOpen = open === name;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      onClick={(e) => onOpen(name, e.currentTarget)}
      className={`group/seg relative flex h-14 min-w-[148px] shrink-0 items-center gap-3 px-4 text-left transition-colors duration-150 hover:bg-s2 max-[700px]:min-w-[132px] max-[700px]:px-3.5 ${isOpen ? "bg-s2" : ""} ${className}`}
    >
      <span aria-hidden className={`absolute inset-x-3 top-0 h-[3px] rounded-b-full transition-[transform,opacity] duration-200 ${active ? "bg-accent opacity-100" : "scale-x-50 bg-accent opacity-0"}`} />
      <span className={`transition-colors ${active ? "text-accent-hi" : "text-fg-3 group-hover/seg:text-fg-2"}`}>{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="text-xs leading-none text-fg-3">{label}</span>
        <span className={`flex items-center gap-2 truncate text-sm font-medium leading-tight ${active ? "text-fg" : "text-fg-2"}`}>{children}</span>
      </span>
      <ChevronDown className={`size-3.5 text-fg-3 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
    </button>
  );
}

function Toolbar({ open, onOpen }: { open: MenuName | null; onOpen: (n: MenuName, el: HTMLElement) => void }) {
  const { options, params, csv, languages, total, otherLanguages, set, reset, anyActive } = useFilters();
  const genres = csv("genres");
  const types = csv("types");
  const genreNames = genres.map((id) => options.genres.find((g) => String(g.id) === id)?.name ?? id);
  const langIsDefault = languages.length === 1 && languages[0] === "en";
  const langNames = languages.map(langName);
  const mins = ([
    ["rt", <TomatoIcon key="rt" fresh className="size-3.5" />, params.rt],
    ["pop", <PopcornIcon key="pop" full className="size-3.5" />, params.pop],
    ["imdb", <ImdbIcon key="imdb" className="h-[10px] w-5" />, params.imdb],
  ] as const).filter(([, , v]) => v && Number(v) > 0);
  const customTrust = (["critics", "audience", "votes"] as const).some((k) => params[k] !== undefined && Number(params[k]) !== THRESHOLD_DEFAULTS[k]);
  const sortLabel = SORTS.find((s) => s.key === (params.sort ?? "newest"))?.label ?? "Newest at home";
  const typeLabels = types.map((t) => WATCH_TYPES.find((w) => w.key === t)?.label ?? t);

  const hint = otherLanguages > 0 && languages.length > 0;
  return (
    <div className="sticky top-0 z-40 border-y border-line bg-bg">
      <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[68px]">
        <div role="toolbar" aria-label="Filters and sort" className="no-scrollbar -mx-4 flex min-w-0 items-center gap-2.5 overflow-x-auto px-4 py-1 min-[701px]:mx-0 min-[701px]:px-0 min-[701px]:py-0 max-[700px]:w-[calc(100%+32px)] max-[700px]:scroll-px-4">
          <div className="flex shrink-0 divide-x divide-line overflow-hidden rounded-2xl border border-line-2 bg-s1 shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_1px_2px_rgb(0_0_0/0.4)]">
            <Seg name="genre" open={open} onOpen={onOpen} icon={<GenreIcon className="size-[18px]" />} label="Genre" active={genres.length > 0}>
              {genres.length === 0 ? "All genres" : genres.length === 1 ? genreNames[0] : `${genreNames[0]} +${genres.length - 1}`}
            </Seg>
            <Seg name="language" open={open} onOpen={onOpen} icon={<Globe className="size-[18px]" />} label="Language" active={!langIsDefault}>
              {languages.length === 0 ? "Any language" : languages.length > 2 ? `${langNames[0]} +${languages.length - 1}` : langNames.join(", ")}
            </Seg>
            <Seg name="scores" open={open} onOpen={onOpen} icon={<Sliders className="size-[18px]" />} label="Min scores" active={mins.length > 0 || customTrust}>
              {mins.length ? (
                <span className="flex items-center gap-2.5">
                  {mins.map(([k, icon, v]) => (
                    <span key={k} className="inline-flex items-center gap-1 text-[13px]">
                      {icon}
                      {v}+
                    </span>
                  ))}
                </span>
              ) : customTrust ? (
                "Custom review minimums"
              ) : (
                "Any score"
              )}
            </Seg>
            <Seg name="how" open={open} onOpen={onOpen} icon={<TicketLike />} label="How you watch" active={types.length > 0}>
              {types.length === 0 ? "Any way" : typeLabels.length > 2 ? `${typeLabels[0]} +${typeLabels.length - 1}` : typeLabels.join(", ")}
            </Seg>
          </div>
          <div className="flex shrink-0 overflow-hidden rounded-2xl border border-line-2 bg-s1 shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_1px_2px_rgb(0_0_0/0.4)]">
            <Seg name="sort" open={open} onOpen={onOpen} icon={<SortIcon className="size-[18px]" />} label="Sort by" active={false} className="min-w-[176px]">
              {sortLabel}
            </Seg>
          </div>
          {anyActive && (
            <button type="button" onClick={reset} className="inline-flex h-10 shrink-0 items-center gap-[7px] rounded-xl px-3 text-sm font-medium text-fg-2 transition-colors hover:bg-s2 hover:text-fg">
              <Reset className="size-3.5" />
              Reset
            </button>
          )}
        </div>
        <div className="ml-auto hidden items-center gap-3.5 whitespace-nowrap text-sm text-fg-2 min-[901px]:flex">
          <span>
            <b className="font-semibold tabular-nums text-fg">{total}</b> {total === 1 ? "movie" : "movies"}
          </span>
          {hint && (
            <button type="button" onClick={() => set("lang", "all")} className="text-fg-2 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg hover:decoration-accent">
              +{otherLanguages} in other languages
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TicketLike() {
  // "how you watch": a play-in-screen glyph
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="11.5" rx="2.2" />
      <path d="m10.5 8.6 3.6 2.15-3.6 2.15Z" />
      <path d="M9 20h6M12 16.5V20" />
    </svg>
  );
}
