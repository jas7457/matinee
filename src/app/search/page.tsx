import type { Metadata } from "next";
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
import { toCards } from "@/lib/search-cards";
import { MAX_PAGE, normalizeQuery, peopleOutrank, QUERY_MAX } from "@/lib/search";
import { searchMovies, searchPeople } from "@/lib/tmdb-search";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";

export const metadata: Metadata = { title: "Search · Matinee", robots: { index: false } };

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
      <Notice title="Search Matinee">Type a movie, actor or director in the search box at the top. Use at least 2 letters.</Notice>
    );
  }

  let movies, people;
  try {
    [movies, people] = await Promise.all([searchMovies(q, 1), searchPeople(q, 1)]);
  } catch {
    return <Notice title="Search is unavailable">We couldn’t reach the movie database just now. Try again in a moment.</Notice>;
  }
  const cards = await toCards(movies.results);
  if (cards.length === 0 && people.results.length === 0) {
    return <Notice title={`No results for “${q}”`}>Check the spelling, or try fewer words, like just the title.</Notice>;
  }

  const { user } = await getDefaults();
  const saved = user ? await getTitleStates(db, user.id, cards.map((c) => c.item.tmdbId)).catch(() => ({})) : {};
  const body = (
    <SearchResults
      // A new search starts the lists over.
      key={q}
      q={q}
      movies={cards}
      moviesMore={movies.page < Math.min(movies.totalPages, MAX_PAGE)}
      totalMovies={movies.totalResults}
      people={people.results}
      peopleMore={people.page < Math.min(people.totalPages, MAX_PAGE)}
      totalPeople={people.totalResults}
      peopleFirst={peopleOutrank(q, movies.results, people.results)}
    />
  );
  return (
    <>
      <h1 className="mt-6 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:mt-8 min-[701px]:text-[30px]">
        Results for <span className="text-fg-2">“{q}”</span>
      </h1>
      {authEnabled() ? (
        <TitlesProvider initial={saved} signedIn={!!user}>
          {body}
        </TitlesProvider>
      ) : (
        body
      )}
    </>
  );
}
