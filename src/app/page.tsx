import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Controls } from "@/components/filters/controls";
import { FiltersProvider } from "@/components/filters-provider";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { MovieList } from "@/components/movie-list";
import { TitlesProvider } from "@/components/titles-provider";
import { PageHeadSlot } from "@/components/page-head";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { authEnabled } from "@/lib/auth-config";
import { effectiveParams, flattenParams } from "@/lib/defaults";
import { PosterGlow } from "@/components/poster-glow";
import { HomeSections } from "@/components/home-sections/slot";
import { CarouselSkeleton } from "@/components/home-sections/skeleton";
import { loadSectionPrefs } from "@/lib/home-sections-prefs";
import { applyHideRatings, parseFilters, type RawParams } from "@/lib/movie-filters";
import { getCountry } from "@/lib/country-db";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { countMovies, getFilterOptions, queryMovies } from "@/lib/movies-query";
import { getDefaults } from "@/lib/user-prefs";
import { loadSmartLists } from "@/lib/smart-list-page";
import { getTitleStates } from "@/lib/titles";
import { firstParam, listTitle } from "@/lib/page-title";

export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  return { title: listTitle("home", firstParam((await searchParams).when)) };
}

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
  const raw = await searchParams;
  // Spoiler-free users: score params and score sorts in the URL are ignored (flattenParams, applyHideRatings), the cards carry no scores.
  const [hide, { prefs: defaults, user }, country] = await Promise.all([getHideRatings(), getDefaults(), getCountry()]);
  const url = flattenParams(raw, hide);
  const params = effectiveParams(defaults, url);
  const [saved, smart] = user ? await Promise.all([getTitleStates(db, user.id).catch(() => ({})), loadSmartLists(user.id, "home", defaults.services ?? "", country, hide)]) : [{}, undefined];
  const filters = applyHideRatings(parseFilters(params), hide);
  const soon = filters.when === "soon";
  const newestFirst = filters.sort === "newest";

  // The home-sections switches load alongside the list queries (one small read), never after them.
  const sectionPrefsP = loadSectionPrefs(db, user?.id ?? null);
  const [page, total, withOtherLanguages, options] = await Promise.all([
    queryMovies(db, filters, { country, userId: user?.id }),
    countMovies(db, filters, country, "home", user?.id),
    filters.languages.length ? countMovies(db, { ...filters, languages: [] }, country, "home", user?.id) : Promise.resolve(null),
    getFilterOptions(db, country, filters, "home", user?.id),
  ]);
  const sectionPrefs = await sectionPrefsP;

  const content = (
    <FiltersProvider options={options} defaults={defaults} url={url} total={total} otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total} signedIn={!!user} hideRatings={hide} views={smart?.views} viewSummaries={smart?.summaries} viewFresh={smart?.fresh}>
      <PosterGlow />
      <Controls between={<HomeSections page={{ scope: "home", filters }} prefs={sectionPrefs} userId={user?.id ?? null} country={country} soon={soon} />} />
      <div className="wrap">
        <MovieList
          key={JSON.stringify(params)}
          initialItems={page.items}
          initialHasMore={page.hasMore}
          params={params}
          heading={soon ? (newestFirst ? "Arriving soon" : filters.sort === "popular" ? "Most anticipated" : "Coming soon") : "All at home"}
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
