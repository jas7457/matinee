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
import { TitlesProvider } from "@/components/titles-provider";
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
import { loadSmartLists } from "@/lib/smart-list-page";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";

export async function generateMetadata({ searchParams }: PageProps<"/theaters">): Promise<Metadata> {
  return { title: listTitle("theaters", firstParam((await searchParams).when)) };
}

export default function TheatersPage({ searchParams }: PageProps<"/theaters">) {
  return (
    <>
      <SiteHeader />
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
  const raw = await searchParams;
  const [hide, { prefs: defaults, user }, country] = await Promise.all([getHideRatings(), getDefaults(), getCountry()]);
  const url = flattenParams(raw, hide);
  const params = effectiveParams(defaults, url);
  const [saved, smart] = user ? await Promise.all([getTitleStates(db, user.id).catch(() => ({})), loadSmartLists(user.id, "theaters", defaults.services ?? "", country, hide)]) : [{}, undefined];
  const filters = applyHideRatings(parseFilters(params, "theaters"), hide);
  const soon = filters.when === "soon";
  const newestFirst = filters.sort === "newest";

  // The home-sections switches load alongside the list queries (one small read), never after them.
  const sectionPrefsP = loadSectionPrefs(db, user?.id ?? null);
  const [page, total, withOtherLanguages, options] = await Promise.all([
    queryMovies(db, filters, { country, scope: "theaters", userId: user?.id }),
    countMovies(db, filters, country, "theaters", user?.id),
    filters.languages.length ? countMovies(db, { ...filters, languages: [] }, country, "theaters", user?.id) : Promise.resolve(null),
    getFilterOptions(db, country, filters, "theaters", user?.id),
  ]);
  const sectionPrefs = await sectionPrefsP;

  const content = (
    <FiltersProvider scope="theaters" options={options} defaults={defaults} url={url} total={total} otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total} signedIn={!!user} hideRatings={hide} views={smart?.views} viewSummaries={smart?.summaries} viewFresh={smart?.fresh}>
      <PosterGlow />
      <Controls between={<HomeSections page={{ scope: "theaters", filters }} prefs={sectionPrefs} userId={user?.id ?? null} country={country} soon={soon} />} />
      <div className="wrap">
        <MovieList
          key={JSON.stringify(params)}
          scope="theaters"
          initialItems={page.items}
          initialHasMore={page.hasMore}
          params={params}
          heading={soon ? (newestFirst ? "Opening soon" : filters.sort === "popular" ? "Most anticipated" : "Coming soon") : "In theaters"}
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

function TheatersSkeleton() {
  return (
    <>
      <CarouselSkeleton />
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
