"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadMoreMovies } from "@/app/actions";
import type { MovieItem } from "@/lib/movies-query";
import { CardSkeleton, MovieCard } from "./movie-card";

/** Endless scroll. Remount (via `key`) when the filters change. */
export function MovieList({
  initialItems,
  initialHasMore,
  params,
}: {
  initialItems: MovieItem[];
  initialHasMore: boolean;
  params: Record<string, string>;
}) {
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const offset = useRef(initialItems.length);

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
    return (
      <div className="mx-auto my-20 max-w-md text-center">
        <p className="font-display text-3xl">Nothing to watch here.</p>
        <p className="mt-3 text-sm text-dim">
          No movies match these filters. Try fewer services, a lower score, or lower review-count minimums.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {items.map((m) => (
          <MovieCard key={m.tmdbId} movie={m} />
        ))}
        {loading && Array.from({ length: 5 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
      <div ref={sentinel} className="h-px" />
      {failed && (
        <p className="mt-8 text-center text-sm text-dim">
          Couldn’t load more.{" "}
          <button onClick={loadMore} className="text-amber underline underline-offset-4">
            Retry
          </button>
        </p>
      )}
      {!hasMore && <p className="mt-10 text-center font-mono text-[10px] uppercase tracking-[0.3em] text-dim">That’s a wrap · {items.length} movies</p>}
    </>
  );
}
