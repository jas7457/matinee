import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Controls } from "@/components/filters/controls";
import { FiltersProvider } from "@/components/filters-provider";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { MovieList } from "@/components/movie-list";
import { NewRail } from "@/components/new-rail";
import { PageHeadSlot } from "@/components/page-head";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ContinueWatching } from "@/components/tv/continue-watching";
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { effectiveParams, flattenParams } from "@/lib/defaults";
import { addDays, fmtShort, todayUS } from "@/lib/format";
import type { RawParams } from "@/lib/movie-filters";
import { RAIL_DAYS } from "@/lib/rail";
import { parseShowFilters } from "@/lib/show-filters";
import { countShows, getShowFilterOptions, queryShows } from "@/lib/shows-query";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { getContinueWatching } from "@/lib/tv-ui-queries";
import { getDefaults } from "@/lib/user-prefs";

export const metadata: Metadata = { title: "Streaming · TV · Matinee" };

export default function TvPage({ searchParams }: PageProps<"/tv">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <PageHeadSlot scope="tv" searchParams={searchParams} />
        {/* Everything below reads the DB / search params at request time. */}
        <Suspense fallback={<TvSkeleton />}>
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
  // What the URL explicitly says, on top of my defaults (profile if signed in, else the prefs cookie). Defaults never go into the URL.
  // The movie default for "Released" is about movies: on TV that filter is the first-air year and starts at "any".
  const url = flattenParams(await searchParams);
  const { prefs: mine, user } = await getDefaults();
  const { released: keepReleased, ...defaults } = mine;
  const params = effectiveParams(defaults, url);
  const saved = user ? keyStates(await getTitleStates(db, user.id, undefined, "tv").catch(() => ({})), "tv") : {};
  const filters = parseShowFilters(params);
  const today = todayUS();
  const cutoff = addDays(today, -RAIL_DAYS);
  const soon = filters.when === "soon";
  const scope = soon ? "soon" : "now";
  const newestFirst = filters.sort === "newest";

  const [page, rail, total, withOtherLanguages, options, upNext] = await Promise.all([
    // Under the rail the grid continues where the rail stops (newest first, Now). Coming soon has no rail.
    queryShows(db, filters, scope, 1, { newBefore: newestFirst && !soon ? cutoff : undefined }),
    soon ? Promise.resolve({ items: [], hasMore: false }) : queryShows(db, { ...filters, sort: "newest" }, "now", 1, { newSince: cutoff, limit: 40 }),
    countShows(db, filters, scope),
    filters.languages.length ? countShows(db, { ...filters, languages: [] }, scope) : Promise.resolve(null),
    getShowFilterOptions(db, filters, scope),
    // "Continue watching" (signed in, only when something waits); a failure just leaves it out.
    user ? getContinueWatching(db, user.id, 12).catch(() => []) : Promise.resolve([]),
  ]);
  const railOn = rail.items.length > 0;

  const content = (
    <FiltersProvider
      scope="tv"
      options={{ ...options, genres: options.genres.map((g) => ({ id: g.id, name: g.name, movieCount: g.showCount })) }}
      defaults={defaults}
      keepReleased={keepReleased}
      url={url}
      total={total}
      otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total}
      signedIn={!!user}
    >
      {upNext.length > 0 && <ContinueWatching items={upNext} className="pb-2 pt-1.5" />}
      <Controls />
      {railOn && <NewRail scope="tv" items={rail.items} since={fmtShort(cutoff, today)} selectedServices={filters.services} />}
      <div className="wrap">
        <MovieList
          key={JSON.stringify(params)}
          scope="tv"
          initialItems={page.items}
          initialHasMore={page.hasMore}
          params={params}
          heading={soon ? (newestFirst ? "Premiering soon" : filters.sort === "popular" ? "Most anticipated" : "Coming soon") : newestFirst && railOn ? "Earlier" : "All streaming"}
          count={newestFirst && !soon ? total - rail.items.length : total}
        />
      </div>
    </FiltersProvider>
  );
  return authEnabled() ? (
    <TitlesProvider initial={saved} signedIn={!!user}>
      {content}
    </TitlesProvider>
  ) : (
    content
  );
}

function TvSkeleton() {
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
