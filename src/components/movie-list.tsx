"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadMoreMovies } from "@/app/actions";
import type { MovieItem } from "@/lib/movies-query";
import { Film, Reset } from "./icons";
import { useFilters } from "./filters-provider";
import { CardSkeleton, GRID, MovieCard } from "./movie-card";

/**
 * The poster grid with endless scroll. Remount (via `key`) when the filters change.
 * `heading` is "All at home", or "Earlier" when the "New this week" rail above already shows the newest.
 */
export function MovieList({
  initialItems,
  initialHasMore,
  params,
  heading,
  count,
}: {
  initialItems: MovieItem[];
  initialHasMore: boolean;
  params: Record<string, string>;
  heading: string;
  count: number;
}) {
  const { reset, otherLanguages, languages, set } = useFilters();
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const offset = useRef(initialItems.length);
  const selected = params.services ? params.services.split(",").filter(Boolean) : [];

  const loadMore = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setFailed(false);
    try {
      const page = await loadMoreMovies(params, offset.current);
      offset.current += page.items.length;
      setItems((prev) => {
        const seen = new Set(prev.map((m) => m.tmdbId));
        return [...prev, ...page.items.filter((m) => !seen.has(m.tmdbId))];
      });
      setHasMore(page.hasMore);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || failed) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && loadMore(), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, failed, loadMore, items.length]);

  if (items.length === 0) {
    // Only the rail matched (everything is "new this week"): nothing to show under it.
    if (count > 0) return null;
    const allLangs = languages.length > 0 && otherLanguages > 0;
    return (
      <div className="mx-auto max-w-[460px] px-5 pb-20 pt-[70px] text-center text-fg-2">
        <Film className="mx-auto mb-[18px] size-14 text-fg-3" />
        <h3 className="mb-2 font-serif text-[32px] font-normal leading-[1.1] text-fg">Nothing in the dark matches</h3>
        <p className="mb-[22px] leading-normal">
          {allLangs
            ? `${otherLanguages} ${otherLanguages === 1 ? "movie matches" : "movies match"} if you include other original languages.`
            : "No movie passes every filter at once. Try fewer services, a lower score, or lower review-count minimums."}
        </p>
        <div className="flex flex-wrap justify-center gap-2.5">
          {allLangs && (
            <button type="button" onClick={() => set("lang", "all")} className="inline-flex h-[46px] items-center rounded-[13px] border border-line-2 bg-s2 px-5 font-semibold text-fg transition-colors hover:border-line-3 hover:bg-s3">
              Include all languages
            </button>
          )}
          <button type="button" onClick={reset} className="inline-flex h-[46px] items-center rounded-[13px] bg-accent px-5 font-semibold text-on-accent transition-[filter] hover:brightness-110">
            Reset filters
          </button>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="all-at-home">
      <div className="mb-4 mt-8 flex items-end gap-3.5 min-[701px]:mt-[34px]">
        <h2 id="all-at-home" className="whitespace-nowrap font-serif text-[30px] font-normal leading-none min-[701px]:text-[34px]">
          {heading}
        </h2>
        <span className="pb-[3px] text-sm text-fg-3">
          <b className="font-medium text-fg-2">{count}</b> {count === 1 ? "movie" : "movies"}
        </span>
      </div>
      <div className={GRID}>
        {items.map((m, i) => (
          <MovieCard key={m.tmdbId} movie={m} sort={params.sort} selectedServices={selected} priority={i < 6} />
        ))}
        {loading && Array.from({ length: 6 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
      <div ref={sentinel} className="h-px" />
      {failed && (
        <p className="mt-8 text-center text-sm text-fg-3">
          Couldn’t load more.{" "}
          <button onClick={loadMore} className="text-accent-hi underline underline-offset-4">
            Retry
          </button>
        </p>
      )}
      {!hasMore && <p className="mt-10 text-center text-sm text-fg-3">That’s a wrap · {items.length} {items.length === 1 ? "movie" : "movies"}</p>}
    </section>
  );
}
