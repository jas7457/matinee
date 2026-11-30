"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ScrollFade } from "../scroll-fade";
import { STUCK_BAR, STUCK_SENTINEL, useStuck } from "../use-stuck";
import { pickedLabel } from "@/lib/filter-labels";
import { allowedSorts } from "@/lib/hide-ratings";
import { LIST_SORTS, LIST_PAGE, filtersActive, lenText, listQuery, releasedText, unitLabel, type ListViewParams, type WatchedFilter } from "@/lib/list-view";
import { LENGTH_PRESETS } from "@/lib/movie-filters";
import { Grid, Rows, Search } from "../icons";
import { CheckRow, PopBody, PopHead } from "../filters/popover-parts";
import { LengthMenu, Radio, ReleasedMenu, ToolbarDialog, ToolPill, useToolbarMenus } from "../filters/toolbar-parts";

type MenuName = "genre" | "released" | "length" | "watched" | "sort";
const WIDTH: Record<MenuName, number> = { genre: 360, released: 340, length: 300, watched: 280, sort: 250 };
const LABEL: Record<MenuName, string> = { genre: "Genre", released: "Released", length: "Length", watched: "Watched", sort: "Sort by" };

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
  /** "Hide ratings": no score sorts in the menu. */
  hideRatings?: boolean;
};

/** Search, filter and sort inside one list. State lives in the URL (the server re-renders the list), so a link keeps the view. */
export function ListToolbar({ slug, k, params, genres, total, size, unit = "movies", ranked, signedIn, hideRatings = false }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const menus = useToolbarMenus<MenuName>(WIDTH);
  const { open, openMenu, close } = menus;
  const [text, setText] = useState(params.q);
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

  const active = filtersActive(params);
  const sortLabel = LIST_SORTS.find((s) => s.key === params.sort)!.label;
  const sortText = params.sort === "list" && ranked ? "Rank" : sortLabel;

  const pill = (name: MenuName, on: boolean, children: string) => (
    <ToolPill aria={`${LABEL[name]}: ${children}`} on={on} isOpen={open?.name === name} onOpen={(el) => openMenu(name, el)}>
      {children}
    </ToolPill>
  );

  // Same as the browse pages: transparent in place, frosted only while stuck.
  const { sentinel, bar } = useStuck();

  return (
    <>
      {pending && <div className="skeleton fixed inset-x-0 top-0 phone:top-[var(--stick-top)] z-[70] h-0.5" />}
      <div ref={sentinel} aria-hidden className={STUCK_SENTINEL} />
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
      {open && (
        <ToolbarDialog menus={menus} label={LABEL[open.name]} done={`Show ${total} ${unitLabel(total, unit)}`}>
        {open.name === "sort" && (
          <>
            <PopHead title="Sort by" />
            <PopBody>
              {allowedSorts(LIST_SORTS, hideRatings).map((s) => (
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
        {open.name === "length" && <LengthMenu value={params.len} presets={LENGTH_PRESETS} onPick={(v) => { go({ len: v }); close(); }} />}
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
        </ToolbarDialog>
      )}
    </>
  );
}
