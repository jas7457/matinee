import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Controls } from "@/components/filters/controls";
import { FiltersProvider } from "@/components/filters-provider";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { MovieList } from "@/components/movie-list";
import { NewRail } from "@/components/new-rail";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { addDays, fmtShort, todayUS } from "@/lib/format";
import { parseFilters, type RawParams } from "@/lib/movie-filters";
import { countMovies, getFilterOptions, queryMovies } from "@/lib/movies-query";
import { parsePrefs, PREFS_COOKIE } from "@/lib/prefs";
import { RAIL_DAYS } from "@/lib/rail";
import { getTrailerKeys } from "@/lib/tmdb-videos";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        {/* Everything below reads the DB / search params at request time. */}
        <Suspense fallback={<HomeSkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  // Always render at request time: the DB is never touched while prerendering.
  await connection();
  const raw = await searchParams;
  // Saved prefs (my services, thresholds) fill in whatever the URL doesn't set.
  const prefs = parsePrefs((await cookies()).get(PREFS_COOKIE)?.value);
  // String-only effective params: for filtering, the controls, the endless-scroll action and the remount key.
  const params: Record<string, string> = { ...prefs };
  for (const [k, v] of Object.entries(raw)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s !== undefined) params[k] = s;
  }
  const filters = parseFilters(params);
  const today = todayUS();
  const cutoff = addDays(today, -RAIL_DAYS);
  const newestFirst = filters.sort === "newest";

  const [page, rail, total, withOtherLanguages, options] = await Promise.all([
    // Under the rail the grid continues where the rail stops (only when sorted newest first).
    queryMovies(db, filters, { homeBefore: newestFirst ? cutoff : undefined }),
    queryMovies(db, { ...filters, sort: "newest" }, { homeSince: cutoff, limit: 40 }),
    countMovies(db, filters),
    filters.languages.length ? countMovies(db, { ...filters, languages: [] }) : Promise.resolve(null),
    getFilterOptions(db, filters),
  ]);
  const railOn = rail.items.length > 0;
  // Trailer keys for the rail's handful of movies only (cached a day); the big grid has none.
  const trailers = railOn ? await getTrailerKeys(rail.items.map((m) => m.tmdbId)).catch(() => ({})) : {};
  const since = railOn ? rail.items.reduce((a, m) => (m.homeReleaseDate && m.homeReleaseDate < a ? m.homeReleaseDate : a), "9999-12-31") : null;
  const selectedServices = filters.services;

  return (
    <FiltersProvider options={options} params={params} total={total} otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total}>
      <Controls />
      {railOn && <NewRail items={rail.items} since={since && since !== "9999-12-31" ? fmtShort(since, today) : null} selectedServices={selectedServices} trailers={trailers} />}
      <div className="wrap">
        <MovieList
          key={JSON.stringify(params)}
          initialItems={page.items}
          initialHasMore={page.hasMore}
          params={params}
          heading={newestFirst && railOn ? "Earlier" : "All at home"}
          count={newestFirst ? total - rail.items.length : total}
        />
      </div>
    </FiltersProvider>
  );
}

function HomeSkeleton() {
  return (
    <>
      <div className="wrap pb-5 pt-1.5">
        <div className="skeleton mb-3 h-4 w-28 rounded" />
        <div className="flex gap-3">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="skeleton h-[68px] flex-1 rounded-[18px]" />
          ))}
        </div>
      </div>
      <div className="border-y border-line">
        <div className="wrap flex h-16 items-center">
          <div className="skeleton h-14 w-[600px] max-w-full rounded-2xl" />
        </div>
      </div>
      <div className="wrap mt-9">
        <div className="skeleton mb-4 h-8 w-48 rounded" />
        <div className={GRID}>
          {Array.from({ length: 10 }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </div>
    </>
  );
}
