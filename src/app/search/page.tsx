import type { Metadata } from "next";
import { firstParam, searchTitle } from "@/lib/page-title";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Search } from "@/components/icons";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { SearchResults } from "@/components/search/search-results";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { searchUsers, USER_SEARCH_PAGE } from "@/lib/friends";
import { toCards } from "@/lib/search-cards";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { MAX_PAGE, mergeTv, normalizeQuery, peopleOutrank, QUERY_MAX, tvOutranks, usersFirst } from "@/lib/search";
import { searchMovies, searchMulti, searchPeople, searchTv } from "@/lib/tmdb-search";
import { searchNotInterested } from "@/lib/search-not-interested";
import { getTitleStates } from "@/lib/titles";
import { getCountry } from "@/lib/country-db";
import { getDefaults } from "@/lib/user-prefs";

export async function generateMetadata({ searchParams }: PageProps<"/search">): Promise<Metadata> {
  return { title: searchTitle(firstParam((await searchParams).q)), robots: { index: false } };
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-10">
        <Suspense
          fallback={
            <div className={`${GRID} mt-10`}>
              {Array.from({ length: 6 }, (_, i) => (
                <CardSkeleton key={i} />
              ))}
            </div>
          }
        >
          <Results searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-[460px] px-5 pb-16 pt-14 text-center text-fg-2">
      <Search className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
      <h1 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">{title}</h1>
      <p className="mb-6 leading-normal">{children}</p>
      <Link href="/" className="btn btn-primary">
        See what’s on
      </Link>
    </div>
  );
}

async function Results({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const raw = (await searchParams).q;
  const rawQ = Array.isArray(raw) ? raw[0] : raw;
  const q = normalizeQuery(rawQ);
  if (!q) {
    return rawQ && rawQ.trim().length > QUERY_MAX ? (
      <Notice title="That’s a long search">Try something shorter (up to {QUERY_MAX} characters).</Notice>
    ) : (
      <Notice title="Search Matinee">Type a movie, show, actor or director in the search box at the top. Use at least 2 letters.</Notice>
    );
  }

  let movies, people, shows, multi;
  try {
    // The multi search only tells which kind TMDB ranks first (a show named like the query beats a movie of the same name).
    [movies, people, shows, multi] = await Promise.all([searchMovies(q, 1), searchPeople(q, 1), searchTv(q, 1), searchMulti(q)]);
  } catch {
    return <Notice title="Search is unavailable">We couldn’t reach the movie database just now. Try again in a moment.</Notice>;
  }
  // Spoiler-free users ("Hide ratings") get cards without scores.
  const [hide, country] = await Promise.all([getHideRatings(), getCountry()]);
  const cards = await toCards(movies.results, country, hide);
  const tv = shows ? mergeTv(shows.results) : [];
  // Matinee users are for signed-in viewers (profiles need an account); a failing user search never takes the page down.
  const { user } = await getDefaults();
  const found = user ? await searchUsers(db, user.id, q, { limit: USER_SEARCH_PAGE }).catch(() => null) : null;
  if (cards.length === 0 && tv.length === 0 && people.results.length === 0 && !found?.users.length) {
    return <Notice title={`No results for “${q}”`}>Check the spelling, or try fewer words, like just the title.</Notice>;
  }

  // Search keeps what the viewer marked "Not interested" (discovery doesn't) and says so on the card (looked up alongside the shelf states).
  const [saved, skipped] = user
    ? await Promise.all([getTitleStates(db, user.id, cards.map((c) => c.item.tmdbId)).catch(() => ({})), searchNotInterested(user.id, cards.map((c) => c.item.tmdbId), tv.map((t) => t.id))])
    : [{}, []];
  const body = (
    <SearchResults
      // A new search starts the lists over.
      key={q}
      q={q}
      movies={cards}
      moviesMore={movies.page < Math.min(movies.totalPages, MAX_PAGE)}
      totalMovies={movies.totalResults}
      tv={tv}
      tvMore={!!shows && shows.page < Math.min(shows.totalPages, MAX_PAGE)}
      totalTv={shows?.totalResults ?? 0}
      tvFirst={!!shows && (!!multi?.tvFirst || tvOutranks(q, movies.results, shows.results))}
      people={people.results}
      peopleMore={people.page < Math.min(people.totalPages, MAX_PAGE)}
      totalPeople={people.totalResults}
      users={found?.users ?? []}
      usersMore={found?.hasMore ?? false}
      totalUsers={found?.total ?? 0}
      usersFirst={usersFirst(q)}
      peopleFirst={peopleOutrank(q, [...movies.results, ...(shows?.results.map((t) => ({ title: t.name })) ?? [])], people.results)}
    />
  );
  return (
    <>
      <h1 className="mt-6 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:mt-8 min-[701px]:text-[30px]">
        Results for <span className="text-fg-2">“{q}”</span>
      </h1>
      {authEnabled() ? (
        <TitlesProvider initial={saved} signedIn={!!user} hideRatings={hide} notInterested={skipped}>
          {body}
        </TitlesProvider>
      ) : (
        body
      )}
    </>
  );
}
