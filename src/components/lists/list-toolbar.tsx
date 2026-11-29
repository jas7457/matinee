"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { SheetHandle, useKeyboardInset, useSheetDrag } from "../sheet";
import { ScrollFade } from "../scroll-fade";
import { STUCK_BAR, useStuck } from "../use-stuck";
import { pickedLabel } from "@/lib/filter-labels";
import { LIST_SORTS, LIST_PAGE, filtersActive, lenText, listQuery, releasedText, unitLabel, type ListViewParams, type WatchedFilter } from "@/lib/list-view";
import { LENGTH_PRESETS, lengthLabel, parseReleased, releasedPresets } from "@/lib/movie-filters";
import { Check, ChevronDown, Grid, Rows, Search } from "../icons";
import { CheckRow, PopBody, PopHead } from "../filters/popover-parts";

type MenuName = "genre" | "released" | "length" | "watched" | "sort";
const WIDTH: Record<MenuName, number> = { genre: 360, released: 340, length: 300, watched: 280, sort: 250 };
const LABEL: Record<MenuName, string> = { genre: "Genre", released: "Released", length: "Length", watched: "Watched", sort: "Sort by" };
const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

const WATCHED_LABEL: Record<WatchedFilter, string> = { any: "Any status", watched: "Watched", unwatched: "Not watched" };

type Props = {
  slug: string;
  /** The valid share token from the URL, kept on every URL this toolbar writes. */
  k: string | null;
  params: ListViewParams;
  genres: { name: string; count: number }[];
  /** Movies matching now / on the list. */
  total: number;
  size: number;
  /** What the list holds: movies, shows, or titles when mixed. */
  unit?: "movies" | "shows" | "titles";
  ranked: boolean;
  signedIn: boolean;
};

/** Search, filter and sort inside one list. State lives in the URL (the server re-renders the list), so a link keeps the view. */
export function ListToolbar({ slug, k, params, genres, total, size, unit = "movies", ranked, signedIn }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<{ name: MenuName; anchor: HTMLElement } | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [text, setText] = useState(params.q);
  const dialog = useRef<HTMLDivElement>(null);
  const dragHandle = useSheetDrag(dialog, () => setOpen(null));
  useKeyboardInset(dialog, !!open);
  const isClient = useIsClient();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const go = useCallback(
    (patch: Partial<ListViewParams>) => {
      const next = { ...params, ...patch, n: patch.n ?? LIST_PAGE };
      const q = new URLSearchParams(listQuery(next));
      if (k) q.set("k", k);
      const qs = q.toString();
      start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [params, k, pathname, router],
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  const close = useCallback(() => setOpen(null), []);
  const openMenu = (name: MenuName, anchor: HTMLElement) => {
    setOpen((cur) => (cur?.name === name ? null : { name, anchor }));
    setRect(anchor.getBoundingClientRect());
  };

  useEffect(() => {
    if (!open) return;
    const place = () => setRect(open.anchor.getBoundingClientRect());
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        open.anchor.focus();
      }
    };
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
  }, [open]);

  const active = filtersActive(params);
  const sortLabel = LIST_SORTS.find((s) => s.key === params.sort)!.label;
  const sortText = params.sort === "list" && ranked ? "Rank" : sortLabel;

  const pill = (name: MenuName, on: boolean, children: string) => {
    const isOpen = open?.name === name;
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={`${LABEL[name]}: ${children}`}
        onClick={(e) => openMenu(name, e.currentTarget)}
        className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150 ${on ? "bg-fg text-bg hover:bg-fg-2" : isOpen ? "bg-white/[0.14] text-fg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
      >
        {children}
        <ChevronDown className={`size-3 transition-transform duration-200 ${on ? "opacity-70" : "text-fg-3"} ${isOpen ? "rotate-180" : ""}`} />
      </button>
    );
  };

  // Same as the browse pages: transparent in place, frosted only while stuck.
  const { sentinel, bar } = useStuck();

  const left = (() => {
    if (!open || typeof window === "undefined") return 10;
    const w = Math.min(WIDTH[open.name], window.innerWidth - 20);
    const l = !rect ? 10 : rect.left + w > window.innerWidth - 10 ? rect.right - w : rect.left;
    return Math.round(Math.min(Math.max(10, l), window.innerWidth - w - 10));
  })();

  return (
    <>
      {pending && <div className="skeleton fixed inset-x-0 top-0 z-[70] h-0.5" />}
      <div ref={sentinel} aria-hidden className="pointer-events-none -mb-px h-px" />
      <div ref={bar} className={STUCK_BAR}>
        <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
          <div role="toolbar" aria-label={`Filter ${slug}`} className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto max-[700px]:flex-1 max-[700px]:py-1 max-[700px]:pr-7 fade-x">
            <ScrollFade />
            <label className="relative shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2" />
              <input
                type="search"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  clearTimeout(timer.current);
                  timer.current = setTimeout(() => go({ q: e.target.value.slice(0, 80) }), 250);
                }}
                aria-label="Search this list"
                placeholder="Search"
                maxLength={80}
                className="h-9 w-[132px] rounded-full bg-white/[0.07] pl-9 pr-3 text-sm text-fg placeholder:text-fg-3 hover:bg-white/[0.11] focus:w-[200px] focus:bg-white/[0.14] focus:outline-none [transition:width_0.2s,background-color_0.15s] [&::-webkit-search-cancel-button]:hidden"
              />
            </label>
            {genres.length > 0 && pill("genre", params.genres.length > 0, pickedLabel(params.genres, "All genres"))}
            <button
              type="button"
              aria-pressed={params.mine}
              onClick={() => (signedIn ? go({ mine: !params.mine }) : router.push(`/sign-in?next=${encodeURIComponent(pathname + (k ? `?k=${k}` : ""))}`))}
              className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${params.mine ? "bg-fg text-bg hover:bg-fg-2" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
            >
              On my services
            </button>
            {pill("released", params.released !== "all", releasedText(params))}
            {pill("length", params.len !== null, lenText(params))}
            {pill("watched", params.watched !== "any", WATCHED_LABEL[params.watched])}
            {active && (
              <button
                type="button"
                onClick={() => {
                  setText("");
                  go({ q: "", genres: [], mine: false, released: "all", len: null, watched: "any" });
                }}
                className="hit press h-9 max-[700px]:h-10 shrink-0 rounded-full px-3 text-sm font-medium text-fg-2 transition-colors hover:text-fg"
              >
                Reset
              </button>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-3 whitespace-nowrap text-sm text-fg-3">
            <span className="hidden min-[901px]:inline">
              <b className="num font-semibold text-fg-2">{total}</b>
              {total !== size ? ` of ${size}` : ""} {unitLabel(size, unit)}
            </span>
            {pill("sort", false, sortText)}
            <span role="group" aria-label="View" className="hidden items-center rounded-full bg-white/[0.07] p-0.5 min-[701px]:flex">
              {(["grid", "list"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={params.view === v}
                  aria-label={v === "grid" ? "Posters" : "Rows"}
                  onClick={() => go({ view: v, n: params.n })}
                  className={`grid size-8 place-items-center rounded-full transition-colors ${params.view === v ? "bg-white/[0.16] text-fg" : "text-fg-3 hover:text-fg"}`}
                >
                  {v === "grid" ? <Grid className="size-4" /> : <Rows className="size-4" />}
                </button>
              ))}
            </span>
          </div>
        </div>
      </div>
      {isClient &&
        open &&
        createPortal(
          <>
            <div onClick={close} className="sheet-backdrop fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)] min-[701px]:hidden" />
            <div
              ref={dialog}
              role="dialog"
              aria-label={LABEL[open.name]}
              style={{ "--l": `${left}px`, "--t": `${Math.round((rect?.bottom ?? 0) + 10)}px`, "--w": `${Math.min(WIDTH[open.name], window.innerWidth - 20)}px` } as React.CSSProperties}
              className="sheet-in fixed z-[60] flex max-h-[min(560px,calc(100vh-120px))] flex-col overflow-hidden rounded-t-[22px] border border-b-0 border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)] max-[700px]:inset-x-0 max-[700px]:bottom-[var(--kb,0px)] max-[700px]:max-h-[min(88dvh,calc(var(--vvh,100dvh)-12px))] min-[701px]:left-[var(--l)] min-[701px]:top-[var(--t)] min-[701px]:w-[var(--w)] min-[701px]:rounded-[20px] min-[701px]:border-b"
            >
              <SheetHandle handle={dragHandle} />
              {open.name === "sort" && (
                <>
                  <PopHead title="Sort by" />
                  <PopBody>
                    {LIST_SORTS.map((s) => (
                      <Radio key={s.key} on={params.sort === s.key} label={s.key === "list" && ranked ? "Rank" : s.label} onClick={() => { go({ sort: s.key }); close(); }} />
                    ))}
                  </PopBody>
                </>
              )}
              {open.name === "genre" && (
                <>
                  <PopHead title="Genre" onClear={params.genres.length ? () => go({ genres: [] }) : undefined} />
                  <PopBody>
                    {genres.map((g) => (
                      <CheckRow key={g.name} on={params.genres.includes(g.name)} label={g.name} count={g.count} onClick={() => go({ genres: params.genres.includes(g.name) ? params.genres.filter((x) => x !== g.name) : [...params.genres, g.name] })} />
                    ))}
                  </PopBody>
                </>
              )}
              {open.name === "released" && <ReleasedMenu value={params.released} onPick={(v) => { go({ released: v }); close(); }} />}
              {open.name === "length" && (
                <>
                  <PopHead title="Length" onClear={params.len !== null ? () => go({ len: null }) : undefined} />
                  <PopBody>
                    <Radio on={params.len === null} label="Any length" onClick={() => { go({ len: null }); close(); }} />
                    {LENGTH_PRESETS.map((m) => (
                      <Radio key={m} on={params.len === m} label={lengthLabel(m)} onClick={() => { go({ len: m }); close(); }} />
                    ))}
                  </PopBody>
                </>
              )}
              {open.name === "watched" && (
                <>
                  <PopHead title="Watched" />
                  <PopBody>
                    {(["any", "watched", "unwatched"] as const).map((w) => (
                      <Radio
                        key={w}
                        on={params.watched === w}
                        label={WATCHED_LABEL[w]}
                        onClick={() => {
                          if (!signedIn && w !== "any") return router.push(`/sign-in?next=${encodeURIComponent(pathname + (k ? `?k=${k}` : ""))}`);
                          go({ watched: w });
                          close();
                        }}
                      />
                    ))}
                    {!signedIn && <p className="px-2.5 pt-2 text-[13px] text-fg-3">Sign in to filter by what you’ve watched.</p>}
                  </PopBody>
                </>
              )}
              <button type="button" onClick={close} className="btn btn-primary mx-4 mb-[calc(14px+env(safe-area-inset-bottom))] mt-1.5 h-[50px] text-base min-[701px]:hidden">
                Show {total} {unitLabel(total, unit)}
              </button>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

function Radio({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={`flex w-full items-center gap-3 rounded-[11px] px-2.5 py-2.5 text-left text-[15px] transition-colors hover:bg-s3 ${on ? "font-semibold" : ""}`}>
      <span className="flex-1">{label}</span>
      {on && <Check className="size-3.5" />}
    </button>
  );
}

/** Released: Any year, This year, Last 5 years, or a range of years. */
function ReleasedMenu({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const spec = parseReleased(value);
  const thisYear = new Date().getFullYear();
  const [from, setFrom] = useState(spec.kind === "range" ? String(spec.from) : "");
  const [to, setTo] = useState(spec.kind === "range" && spec.to !== null ? String(spec.to) : "");
  const apply = () => {
    const f = /^\d{4}$/.test(from) ? from : "";
    const t = /^\d{4}$/.test(to) ? to : "";
    if (!f && !t) return;
    onPick(`${f}-${t}`);
  };
  return (
    <>
      <PopHead title="Released" onClear={value !== "all" ? () => onPick("all") : undefined} />
      <PopBody>
        <Radio on={value === "all"} label="Any year" onClick={() => onPick("all")} />
        {releasedPresets(thisYear).map((p) => (
          <Radio key={p.key} on={value === p.value} label={`${p.label} · ${p.hint}`} onClick={() => onPick(p.value)} />
        ))}
        <div className="mt-2 border-t border-line px-2.5 pt-3.5">
          <p className="mb-2 text-[13px] font-medium text-fg-2">Between years</p>
          <div className="flex items-center gap-2">
            <input inputMode="numeric" maxLength={4} value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ""))} placeholder="From" aria-label="From year" className="num h-10 w-[84px] rounded-[11px] border border-line-2 bg-bg px-3 text-sm text-fg focus:border-line-3 focus:outline-none" />
            <span className="text-fg-3">to</span>
            <input inputMode="numeric" maxLength={4} value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))} placeholder="Now" aria-label="To year" className="num h-10 w-[84px] rounded-[11px] border border-line-2 bg-bg px-3 text-sm text-fg focus:border-line-3 focus:outline-none" />
            <button type="button" onClick={apply} className="ml-auto h-10 rounded-full border border-line-3 px-4 text-sm font-medium hover:border-fg-3">
              Apply
            </button>
          </div>
        </div>
      </PopBody>
    </>
  );
}
