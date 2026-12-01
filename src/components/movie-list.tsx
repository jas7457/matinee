"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadMoreMovies, loadMoreShows } from "@/app/actions";
import { countAfterMarks, dropMarked, nextOffset } from "@/lib/not-interested-view";
import { loadsOnScroll } from "@/lib/paging";
import { titleKey } from "@/lib/title-key";
import type { MovieItem } from "@/lib/movies-query";
import type { ShowItem } from "@/lib/shows-query";
import { Film } from "./icons";
import { useFilters, type FilterScope } from "./filters-provider";
import { CardSkeleton, GRID, MovieCard } from "./movie-card";
import { useNewSince } from "./smart-list/new-since";
import { isNewArrival } from "@/lib/smart-list";
import { ShowCard } from "./show-card";
import { useTitles } from "./titles-provider";

type Item = MovieItem | ShowItem;

/** One card, by what it is: the TV pages list shows, the movie pages movies. */
function Card({ item, scope, sort, selected, priority, since }: { item: Item; scope: FilterScope; sort?: string; selected: string[]; priority: boolean; since: string | null }) {
  // On a smart list's page, what arrived after the owner's last look says "New" instead of its date.
  const arrival = scope === "tv" ? (item as ShowItem).arrival : scope === "theaters" ? (item as MovieItem).theatersArrival : (item as MovieItem).homeArrival;
  const chip = isNewArrival(arrival, since) ? { label: "New", highlight: true } : undefined;
  return scope === "tv" ? (
    <ShowCard show={item as ShowItem} sort={sort} selectedServices={selected} priority={priority} glow chip={chip} hideNotInterested />
  ) : (
    <MovieCard movie={item as MovieItem} sort={sort} selectedServices={selected} priority={priority} scope={scope} glow chip={chip} hideNotInterested />
  );
}

/**
 * The poster grid with endless scroll for the first few pages, then a "Load more" button (so the footer, with its required
 * credits, can be reached). Remount (via `key`) when the filters change. One plain list: no rail, no week groups
 * (Coming soon is simply soonest first; the date chips on the cards say when).
 */
export function MovieList({
  initialItems,
  initialHasMore,
  params,
  heading,
  count,
  scope = "home",
  readOnly = false,
  sharedViewId,
}: {
  initialItems: Item[];
  initialHasMore: boolean;
  params: Record<string, string>;
  heading: string;
  count: number;
  scope?: FilterScope;
  /** Somebody else's smart list: no filters to change, so the empty state has nothing to offer. */
  readOnly?: boolean;
  /** Somebody else's smart list: the next pages come in the owner's country (the server re-checks who may open it and finds the country itself). */
  sharedViewId?: string;
}) {
  const { reset, otherLanguages, languages, set, when, anyActive } = useFilters();
  const since = useNewSince();
  const soon = when === "soon";
  const tv = scope === "tv";
  const unit = (n: number) => (tv ? (n === 1 ? "show" : "shows") : n === 1 ? "movie" : "movies");
  const [items, setItems] = useState<Item[]>(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);
  // How many titles the server has handed out so far, and how many of them are marked "Not interested" now (the grid drops those at once,
  // and the server no longer counts them, so the next page starts that much earlier: `nextOffset`).
  const offset = useRef(initialItems.length);
  const titles = useTitles();
  const shown = dropMarked(items, (m) => !!titles?.isNotInterested(titleKey(tv ? "tv" : "movie", m.tmdbId)));
  const marked = items.length - shown.length;
  const total = countAfterMarks(count, marked, shown.length);
  const markedNow = useRef(marked);
  useEffect(() => {
    markedNow.current = marked;
  });
  // Pages fetched by scrolling so far (the first render is not one of them).
  const [autoLoaded, setAutoLoaded] = useState(0);
  const auto = loadsOnScroll(autoLoaded);
  const selected = params.services ? params.services.split(",").filter(Boolean) : [];

  const loadMore = useCallback(async (byScroll = false) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setFailed(false);
    try {
      const page = tv ? await loadMoreShows(params, nextOffset(offset.current, markedNow.current), sharedViewId) : await loadMoreMovies(params, nextOffset(offset.current, markedNow.current), scope, sharedViewId);
      offset.current += page.items.length;
      setItems((prev) => {
        const seen = new Set(prev.map((m) => m.tmdbId));
        return [...prev, ...page.items.filter((m) => !seen.has(m.tmdbId))];
      });
      setHasMore(page.hasMore);
      if (byScroll) setAutoLoaded((n) => n + 1);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [params, scope, tv, sharedViewId]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || failed || !auto) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && loadMore(true), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, failed, auto, loadMore, shown.length]);

  // Everything loaded is gone (marked) and the server has no more: the same as an empty list.
  const empty = shown.length === 0 && !hasMore;
  if (empty && readOnly) {
    return (
      <div className="mx-auto max-w-[460px] px-5 pb-20 pt-[70px] text-center text-fg-2">
        <Film className="mx-auto mb-[18px] size-14" strokeWidth={1.25} />
        <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Nothing matches right now</h3>
        <p className="leading-normal">This smart list is empty at the moment. New titles show up here as they arrive.</p>
      </div>
    );
  }
  if (empty) {
    const allLangs = languages.length > 0 && otherLanguages > 0;
    if (soon && !allLangs && !anyActive) {
      // Nothing at all is announced (not a filter problem).
      return (
        <div className="mx-auto max-w-[460px] px-5 pb-20 pt-[70px] text-center text-fg-2">
          <Film className="mx-auto mb-[18px] size-14" strokeWidth={1.25} />
          <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Nothing announced yet</h3>
          <p className="leading-normal">
            {tv
              ? "New seasons and premieres show up here once a date is announced. Check back soon."
              : scope === "home"
              ? "Home release dates are usually announced one to two weeks ahead, so this list fills up as they are. Check back soon."
              : "No upcoming theatrical release is announced yet. Check back soon."}
          </p>
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-[460px] px-5 pb-20 pt-[70px] text-center text-fg-2">
        <Film className="mx-auto mb-[18px] size-14" strokeWidth={1.25} />
        <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Nothing in the dark matches</h3>
        <p className="mb-[22px] leading-normal">
          {allLangs
            ? `${otherLanguages} ${otherLanguages === 1 ? `${unit(1)} matches` : `${unit(2)} match`} if you include other original languages.`
            : tv
              ? soon
                ? "No announced season passes every filter at once. Try fewer services, a lower score, or another status."
                : "No show passes every filter at once. Try fewer services, a lower score, or lower review-count minimums."
            : soon
              ? scope === "home"
                ? "No announced release passes every filter at once. Home dates are usually announced one to two weeks ahead, so try fewer services, a lower score, or another way to watch."
                : "No upcoming release passes every filter at once. Try another genre or a lower score."
              : scope === "theaters"
              ? "No movie in theaters passes every filter at once. Try a lower score or lower review-count minimums."
              : "No movie passes every filter at once. Try fewer services, a lower score, or lower review-count minimums."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          {allLangs && (
            <button type="button" onClick={() => set("lang", "all")} className="btn btn-text">
              Include all languages
            </button>
          )}
          <button type="button" onClick={reset} className="btn btn-primary">
            Reset filters
          </button>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="all-at-home">
      <div className="mb-4 mt-8 flex items-end gap-3.5 min-[701px]:mt-[34px]">
        <h2 id="all-at-home" className="whitespace-nowrap text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
          {heading}
        </h2>
        <span className="pb-[3px] text-sm text-fg-3">
          <b className="num font-medium text-fg-2">{total}</b> {unit(total)}
        </span>
      </div>
      <div className={GRID}>
        {shown.map((m, i) => (
          <Card key={m.tmdbId} item={m} scope={scope} sort={params.sort} selected={selected} priority={i < 6} since={soon ? null : since} />
        ))}
        {loading && Array.from({ length: 6 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
      <div ref={sentinel} className="h-px" />
      {failed && (
        <p className="mt-8 text-center text-sm text-fg-3">
          Couldn’t load more.{" "}
          <button onClick={() => loadMore(auto)} className="text-fg underline underline-offset-4">
            Retry
          </button>
        </p>
      )}
      {/* After the scroll-loaded pages, the next ones wait for a click, so the page has an end and the footer is reachable. */}
      {hasMore && !auto && !failed && (
        <div className="mt-10 flex flex-col items-center gap-3.5">
          <p className="num text-sm text-fg-3">
            Showing {shown.length} of {total}
          </p>
          <button type="button" onClick={() => loadMore()} disabled={loading} className="btn btn-primary min-w-[168px] disabled:opacity-60">
            {loading ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
      {!hasMore && <p className="mt-10 text-center text-sm text-fg-3">That’s a wrap · {shown.length} {unit(shown.length)}</p>}
    </section>
  );
}
