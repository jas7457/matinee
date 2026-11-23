import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Controls } from "@/components/filters/controls";
import { FiltersProvider } from "@/components/filters-provider";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { MovieList } from "@/components/movie-list";
import { TitlesProvider } from "@/components/titles-provider";
import { NewRail } from "@/components/new-rail";
import { PageHeadSlot } from "@/components/page-head";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { addDays, fmtShort, todayUS } from "@/lib/format";
import { authEnabled } from "@/lib/auth-config";
import { effectiveParams, flattenParams } from "@/lib/defaults";
import { parseFilters, type RawParams } from "@/lib/movie-filters";
import { countMovies, getFilterOptions, queryMovies } from "@/lib/movies-query";
import { RAIL_DAYS } from "@/lib/rail";
import { getDefaults } from "@/lib/user-prefs";
import { listViews } from "@/lib/saved-views";
import { getTitleStates } from "@/lib/titles";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <PageHeadSlot scope="home" searchParams={searchParams} />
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
  // What the URL explicitly says, on top of my defaults (profile if signed in, else the prefs cookie). Defaults never go into the URL.
  const url = flattenParams(await searchParams);
  const { prefs: defaults, user } = await getDefaults();
  const params = effectiveParams(defaults, url);
  const [saved, views] = user ? await Promise.all([getTitleStates(db, user.id).catch(() => ({})), listViews(db, user.id, "home").catch(() => [])]) : [{}, []];
  const filters = parseFilters(params);
  const today = todayUS();
  const cutoff = addDays(today, -RAIL_DAYS);
  const soon = filters.when === "soon";
  const newestFirst = filters.sort === "newest";

  const [page, rail, total, withOtherLanguages, options] = await Promise.all([
    // Under the rail the grid continues where the rail stops (only when sorted newest first). Coming soon has no rail.
    queryMovies(db, filters, { homeBefore: newestFirst && !soon ? cutoff : undefined }),
    soon ? Promise.resolve({ items: [], hasMore: false }) : queryMovies(db, { ...filters, sort: "newest" }, { homeSince: cutoff, limit: 40 }),
    countMovies(db, filters),
    filters.languages.length ? countMovies(db, { ...filters, languages: [] }) : Promise.resolve(null),
    getFilterOptions(db, filters),
  ]);
  const railOn = rail.items.length > 0;
  const since = railOn ? rail.items.reduce((a, m) => (m.homeReleaseDate && m.homeReleaseDate < a ? m.homeReleaseDate : a), "9999-12-31") : null;
  const selectedServices = filters.services;

  const content = (
    <FiltersProvider options={options} defaults={defaults} url={url} total={total} otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total} signedIn={!!user} views={views}>
      <Controls />
      {railOn && <NewRail items={rail.items} since={since && since !== "9999-12-31" ? fmtShort(since, today) : null} selectedServices={selectedServices} />}
      <div className="wrap">
        <MovieList
          key={JSON.stringify(params)}
          initialItems={page.items}
          initialHasMore={page.hasMore}
          params={params}
          heading={soon ? (newestFirst ? "Arriving soon" : filters.sort === "popular" ? "Most anticipated" : "Coming soon") : newestFirst && railOn ? "Earlier" : "All at home"}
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
