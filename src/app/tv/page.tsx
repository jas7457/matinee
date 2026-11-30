import type { Metadata } from "next";
import { firstParam, listTitle } from "@/lib/page-title";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Controls } from "@/components/filters/controls";
import { FiltersProvider } from "@/components/filters-provider";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { MovieList } from "@/components/movie-list";
import { PageHeadSlot } from "@/components/page-head";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ContinueWatching } from "@/components/tv/continue-watching";
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { effectiveParams, flattenParams } from "@/lib/defaults";
import { PosterGlow } from "@/components/poster-glow";
import { HomeSections } from "@/components/home-sections/slot";
import { CarouselSkeleton } from "@/components/home-sections/skeleton";
import { loadSectionPrefs } from "@/lib/home-sections-prefs";
import type { RawParams } from "@/lib/movie-filters";
import { parseShowFilters } from "@/lib/show-filters";
import { applyHideRatings } from "@/lib/movie-filters";
import { getCountry } from "@/lib/country-db";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { countShows, getShowFilterOptions, queryShows } from "@/lib/shows-query";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { getContinueWatching } from "@/lib/tv-ui-queries";
import { loadSmartLists } from "@/lib/smart-list-page";
import { getDefaults } from "@/lib/user-prefs";

export async function generateMetadata({ searchParams }: PageProps<"/tv">): Promise<Metadata> {
  return { title: listTitle("tv", firstParam((await searchParams).when)) };
}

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
  const raw = await searchParams;
  const [hide, { prefs: mine, user }, country] = await Promise.all([getHideRatings(), getDefaults(), getCountry()]);
  const url = flattenParams(raw, hide);
  const { released: keepReleased, ...defaults } = mine;
  const params = effectiveParams(defaults, url);
  const [saved, smart] = user ? await Promise.all([getTitleStates(db, user.id, undefined, "tv").catch(() => ({})).then((x) => keyStates(x, "tv")), loadSmartLists(user.id, "tv", defaults.services ?? "", country, hide)]) : [{}, undefined];
  const filters = applyHideRatings(parseShowFilters(params), hide);
  const soon = filters.when === "soon";
  const scope = soon ? "soon" : "now";
  const newestFirst = filters.sort === "newest";

  // The home-sections switches load alongside the list queries (one small read), never after them.
  const sectionPrefsP = loadSectionPrefs(db, user?.id ?? null);
  const [page, total, withOtherLanguages, options, upNext] = await Promise.all([
    queryShows(db, filters, scope, 1, { country, userId: user?.id }),
    countShows(db, filters, country, scope, user?.id),
    filters.languages.length ? countShows(db, { ...filters, languages: [] }, country, scope, user?.id) : Promise.resolve(null),
    getShowFilterOptions(db, country, filters, scope, user?.id),
    // "Continue watching" (signed in, only when something waits); a failure just leaves it out.
    user ? getContinueWatching(db, user.id, 12).catch(() => []) : Promise.resolve([]),
  ]);
  const sectionPrefs = await sectionPrefsP;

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
      hideRatings={hide}
      views={smart?.views}
      viewSummaries={smart?.summaries}
      viewFresh={smart?.fresh}
    >
      <PosterGlow />
      {upNext.length > 0 && <ContinueWatching items={upNext} className="pb-2 pt-1.5" />}
      <Controls between={<HomeSections page={{ scope: "tv", filters }} prefs={sectionPrefs} userId={user?.id ?? null} country={country} soon={soon} />} />
      <div className="wrap">
        <MovieList
          key={JSON.stringify(params)}
          scope="tv"
          initialItems={page.items}
          initialHasMore={page.hasMore}
          params={params}
          heading={soon ? (newestFirst ? "Premiering soon" : filters.sort === "popular" ? "Most anticipated" : "Coming soon") : "All streaming"}
          count={total}
        />
      </div>
    </FiltersProvider>
  );
  return authEnabled() ? (
    <TitlesProvider initial={saved} signedIn={!!user} hideRatings={hide}>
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
      <CarouselSkeleton />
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
