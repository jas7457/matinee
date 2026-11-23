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
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { effectiveParams, flattenParams } from "@/lib/defaults";
import { addDays, fmtShort, todayUS } from "@/lib/format";
import { parseFilters, type RawParams } from "@/lib/movie-filters";
import { countMovies, getFilterOptions, queryMovies } from "@/lib/movies-query";
import { RAIL_DAYS } from "@/lib/rail";
import { listViews } from "@/lib/saved-views";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";

export const metadata: Metadata = { title: "In Theaters · Matinee" };

export default function TheatersPage({ searchParams }: PageProps<"/theaters">) {
  return (
    <>
      <SiteHeader active="theaters" />
      <main className="flex-1">
        <PageHeadSlot scope="theaters" searchParams={searchParams} />
        {/* Everything below reads the DB / search params at request time. */}
        <Suspense fallback={<TheatersSkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  await connection();
  // The URL holds only what the visitor changed; my defaults (language, review-count minimums) come from the profile / cookie.
  const url = flattenParams(await searchParams);
  const { prefs: defaults, user } = await getDefaults();
  const params = effectiveParams(defaults, url);
  const [saved, views] = user ? await Promise.all([getTitleStates(db, user.id).catch(() => ({})), listViews(db, user.id, "theaters").catch(() => [])]) : [{}, []];
  const filters = parseFilters(params, "theaters");
  const today = todayUS();
  const cutoff = addDays(today, -RAIL_DAYS);
  const soon = filters.when === "soon";
  const newestFirst = filters.sort === "newest";

  const [page, rail, total, withOtherLanguages, options] = await Promise.all([
    // Under the rail the grid continues where the rail stops (only when sorted newest first). Coming soon has no rail.
    queryMovies(db, filters, { scope: "theaters", homeBefore: newestFirst && !soon ? cutoff : undefined }),
    soon ? Promise.resolve({ items: [], hasMore: false }) : queryMovies(db, { ...filters, sort: "newest" }, { scope: "theaters", homeSince: cutoff, limit: 40 }),
    countMovies(db, filters, "theaters"),
    filters.languages.length ? countMovies(db, { ...filters, languages: [] }, "theaters") : Promise.resolve(null),
    getFilterOptions(db, filters, "theaters"),
  ]);
  const railOn = rail.items.length > 0;
  const since = railOn ? rail.items.reduce((a, m) => (m.usTheatricalDate && m.usTheatricalDate < a ? m.usTheatricalDate : a), "9999-12-31") : null;

  const content = (
    <FiltersProvider scope="theaters" options={options} defaults={defaults} url={url} total={total} otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total} signedIn={!!user} views={views}>
      <Controls />
      {railOn && <NewRail scope="theaters" items={rail.items} since={since && since !== "9999-12-31" ? fmtShort(since, today) : null} selectedServices={[]} />}
      <div className="wrap">
        <MovieList
          key={JSON.stringify(params)}
          scope="theaters"
          initialItems={page.items}
          initialHasMore={page.hasMore}
          params={params}
          heading={soon ? (newestFirst ? "Opening soon" : filters.sort === "popular" ? "Most anticipated" : "Coming soon") : newestFirst && railOn ? "Earlier" : "In theaters"}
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

function TheatersSkeleton() {
  return (
    <>
      <div className="border-y border-line">
        <div className="wrap flex h-16 items-center">
          <div className="skeleton h-9 w-[420px] max-w-full rounded-full" />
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
