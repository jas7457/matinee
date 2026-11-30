"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ScrollFade } from "../scroll-fade";
import { Search, SortIcon } from "../icons";
import { CheckRow, PopBody, PopHead } from "../filters/popover-parts";
import { LengthMenu, Radio, ReleasedMenu, ToolbarDialog, TogglePill, ToolPill, useToolbarMenus } from "../filters/toolbar-parts";
import { pickedLabel } from "@/lib/filter-labels";
import {
  DEFAULT_SORT,
  RATING_FILTERS,
  RESET_FILTERS,
  SEEN_FILTERS,
  activityHref,
  filtersActive,
  ratingFiltersFor,
  lenText,
  releasedText,
  sortsFor,
  type ActivityBase,
  type ActivityGuard,
  type ActivityParams,
} from "@/lib/activity-view";
import { LENGTH_PRESETS } from "@/lib/movie-filters";

type MenuName = "sort" | "rating" | "genre" | "released" | "length" | "seen";
const WIDTH: Record<MenuName, number> = { sort: 260, rating: 280, genre: 360, released: 340, length: 300, seen: 290 };
const LABEL: Record<MenuName, string> = { sort: "Sort by", rating: "Rating", genre: "Genre", released: "Released", length: "Length", seen: "Seen by me" };

type Props = {
  base: ActivityBase;
  params: ActivityParams;
  genres: { name: string; count: number }[];
  /** Titles matching now / on the shelf. */
  total: number;
  size: number;
  unit: "titles" | "movies" | "shows";
  /** My own shelves: no "Seen by me" (it would only say "yes" about everything). */
  isSelf: boolean;
  /** "Hide ratings": no score sorts; on somebody else's shelves also no Rating filter and no rating sorts. */
  hideRatings?: boolean;
  /** The Media switch, repeated at the start of the pill row on a phone (a computer has it beside the shelves). */
  lead: ReactNode;
};

const unitLabel = (n: number, unit: Props["unit"]) => (n === 1 ? unit.slice(0, -1) : unit);

/**
 * Search, filter and sort a person's titles: the same pills for my Library and for a friend's profile (list pages share the pill / menu
 * parts). State lives in the URL (the server re-renders the grid), so a link keeps the view and Back works.
 */
export function ActivityToolbar({ base, params, genres, total, size, unit, isSelf, hideRatings = false, lead }: Props) {
  const guard: ActivityGuard = { hideRatings, self: isSelf };
  const router = useRouter();
  const [pending, start] = useTransition();
  const menus = useToolbarMenus<MenuName>(WIDTH);
  const { open, openMenu, close } = menus;
  const [text, setText] = useState(params.q);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const go = useCallback(
    (patch: Partial<ActivityParams>) => start(() => router.replace(activityHref(base, params, patch, { hideRatings, self: isSelf }), { scroll: false })),
    [base, params, router, hideRatings, isSelf],
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  const sorts = sortsFor(params.shelf, guard);
  const showRatingPill = ratingFiltersFor(guard).length > 0;
  const sortLabel = sorts.find((s) => s.key === params.sort)?.label ?? "Recently updated";
  const active = filtersActive(params);
  const ratingOn = params.rating !== "any" || params.review;
  const ratingLabel =
    !ratingOn ? "Rating" : [params.rating !== "any" ? RATING_FILTERS.find((r) => r.key === params.rating)!.label : null, params.review ? "Has review" : null].filter(Boolean).join(" · ");
  const pill = (name: MenuName, on: boolean, children: string) => (
    <ToolPill aria={`${LABEL[name]}: ${children}`} on={on} isOpen={open?.name === name} onOpen={(el) => openMenu(name, el)}>
      {children}
    </ToolPill>
  );

  return (
    <>
      {pending && <div className="skeleton fixed inset-x-0 top-0 phone:top-[var(--stick-top)] z-[70] h-0.5" />}
      <div className="mb-6 flex items-center gap-3">
        <div role="toolbar" aria-label="Filter titles" className="fade-x no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto max-[700px]:py-1 max-[700px]:pr-7">
          <ScrollFade />
          <div className="shrink-0 min-[701px]:hidden">{lead}</div>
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
              aria-label="Search these titles"
              placeholder="Search"
              maxLength={80}
              className="h-9 w-[132px] rounded-full bg-white/[0.07] pl-9 pr-3 text-sm text-fg placeholder:text-fg-3 hover:bg-white/[0.11] focus:w-[200px] focus:bg-white/[0.14] focus:outline-none max-[700px]:h-10 [transition:width_0.2s,background-color_0.15s] [&::-webkit-search-cancel-button]:hidden"
            />
          </label>
          {/* Not on Want to watch (nothing is rated there yet), unless a rating filter is on: it has to stay visible to be cleared. */}
          {showRatingPill && (params.shelf !== "want_to_watch" || ratingOn) && pill("rating", ratingOn, ratingLabel)}
          {genres.length > 0 && pill("genre", params.genres.length > 0, pickedLabel(params.genres, "Genre"))}
          {pill("released", params.released !== "all", params.released === "all" ? "Released" : releasedText(params))}
          {pill("length", params.len !== null, params.len === null ? "Length" : lenText(params))}
          <TogglePill on={params.mine} onClick={() => go({ mine: !params.mine })}>
            On my services
          </TogglePill>
          {!isSelf && pill("seen", params.seen !== "any", params.seen === "unseen" ? "Not seen by me" : "Seen by me")}
          {active && (
            <button
              type="button"
              onClick={() => {
                setText("");
                go(RESET_FILTERS);
              }}
              className="hit press h-9 shrink-0 rounded-full px-3 text-sm font-medium text-fg-2 transition-colors hover:text-fg max-[700px]:h-10"
            >
              Reset
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3 whitespace-nowrap text-sm text-fg-3">
          <span className="hidden min-[901px]:inline">
            <b className="num font-semibold text-fg-2">{total}</b>
            {total !== size ? ` of ${size}` : ""} {unitLabel(size, unit)}
          </span>
          <ToolPill aria={`${LABEL.sort}: ${sortLabel}`} on={false} isOpen={open?.name === "sort"} onOpen={(el) => openMenu("sort", el)} dot={params.sort !== DEFAULT_SORT} phoneIconOnly>
            <SortIcon className="size-4 text-fg-3" />
            <span className="max-[700px]:sr-only">{sortLabel}</span>
          </ToolPill>
        </div>
      </div>
      {open && (
        <ToolbarDialog menus={menus} label={LABEL[open.name]} done={`Show ${total} ${unitLabel(total, unit)}`}>
          {open.name === "sort" && (
            <>
              <PopHead title="Sort by" />
              <PopBody>
                {sorts.map((s) => (
                  <Radio key={s.key} on={params.sort === s.key} label={s.label} onClick={() => { go({ sort: s.key }); close(); }} />
                ))}
              </PopBody>
            </>
          )}
          {open.name === "rating" && (
            <>
              <PopHead title="Rating" onClear={ratingOn ? () => go({ rating: "any", review: false }) : undefined} />
              <PopBody>
                {RATING_FILTERS.map((r) => (
                  <Radio key={r.key} on={params.rating === r.key} label={r.label} onClick={() => go({ rating: r.key })} />
                ))}
                <div className="mt-2 border-t border-line pt-2">
                  <CheckRow on={params.review} label="Has a written review" onClick={() => go({ review: !params.review })} />
                </div>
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
          {open.name === "seen" && (
            <>
              <PopHead title="Seen by me" />
              <PopBody>
                {SEEN_FILTERS.map((s) => (
                  <Radio key={s.key} on={params.seen === s.key} label={s.label} onClick={() => { go({ seen: s.key }); close(); }} />
                ))}
              </PopBody>
            </>
          )}
        </ToolbarDialog>
      )}
    </>
  );
}
