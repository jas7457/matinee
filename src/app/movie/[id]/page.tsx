import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { MovieDetailView, movieThemeOf } from "@/components/movie-detail/movie-detail";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { authEnabled } from "@/lib/auth-config";
import { parseFilters } from "@/lib/movie-filters";
import { getMovieDetail, getSimilarMovies } from "@/lib/movies-query";
import { getMovieExtras } from "@/lib/tmdb-extras";
import { getTmdbRelatedIds } from "@/lib/tmdb-similar";
import { getDefaults } from "@/lib/user-prefs";
import { getTitle, getTitleStates } from "@/lib/titles";
import { FriendsOnTitle } from "@/components/social/friends-on-title";
import { getPrivacy } from "@/lib/profile";
import { getFriendsOnTitle } from "@/lib/social-queries";

export const metadata: Metadata = { title: "Matinee" };

export default function MoviePage({ params }: PageProps<"/movie/[id]">) {
  return (
    <>
      {/* The header floats over the hero artwork. */}
      <div className="relative flex-1">
        {/* The header is inside the boundary so it can take the movie's accent (server-rendered, no flash of coral). While loading it is neutral. */}
        <Suspense
          fallback={
            <>
              <SiteHeader overlay accent="var(--fg-3)" />
              <main>
                <DetailSkeleton />
              </main>
            </>
          }
        >
          <Detail params={params} />
        </Suspense>
      </div>
      <SiteFooter />
    </>
  );
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id: raw } = await params;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) notFound();

  // Same review-count thresholds as the list (my defaults), so faded scores match.
  const { prefs, user } = await getDefaults();
  const f = parseFilters(prefs);
  const [movie, extras, related] = await Promise.all([
    getMovieDetail(db, id, f),
    getMovieExtras(id).catch(() => null),
    getTmdbRelatedIds(id).catch(() => ({ recommended: [], similar: [] })),
  ]);
  if (!movie) notFound();
  // Movies you can watch now: TMDB's picks that we list, then the closest by genre.
  const similar = await getSimilarMovies(db, { tmdbId: id, originalLanguage: movie.originalLanguage, genreIds: movie.genreIds }, related, f, 8).catch(() => []);

  const saved: Record<number, ClientTitle> = {};
  if (user) {
    const [mine, others] = await Promise.all([getTitle(db, user.id, id).catch(() => null), getTitleStates(db, user.id, similar.map((m) => m.tmdbId)).catch(() => ({}))]);
    Object.assign(saved, others);
    if (mine) {
      saved[id] = {
        status: mine.status,
        rating: mine.rating,
        review: mine.review,
        reviewVisibility: mine.reviewVisibility,
        reviewCreatedAt: mine.reviewCreatedAt?.toISOString() ?? null,
        reviewUpdatedAt: mine.reviewUpdatedAt?.toISOString() ?? null,
      };
    }
  }
  // Friends who have this movie, and my default review visibility (signed in only).
  const [social, privacy] = user
    ? await Promise.all([getFriendsOnTitle(db, user.id, id).catch(() => null), getPrivacy(db, user.id).catch(() => null)])
    : [null, null];
  // "My services" (my defaults) sort first in Where to watch.
  const view = (
    <MovieDetailView
      movie={movie}
      extras={extras}
      similar={similar}
      mine={f.services}
      friends={social ? <FriendsOnTitle entries={social.entries} average={social.average} /> : undefined}
      friendsAverage={social?.average}
      defaultReviewVisibility={privacy?.defaultReviewVisibility}
    />
  );
  return (
    <>
      <SiteHeader overlay accent={movieThemeOf(movie).vars["--accent"]} />
      <main>
        {authEnabled() ? (
          <TitlesProvider initial={saved} signedIn={!!user}>
            {view}
          </TitlesProvider>
        ) : (
          view
        )}
      </main>
    </>
  );
}

function DetailSkeleton() {
  return (
    <>
      <div className="h-[360px] min-[701px]:h-[512px] min-[1180px]:h-[592px]" />
      <div className="wrap -mt-[110px] flex gap-4 min-[701px]:-mt-[230px] min-[701px]:gap-9 min-[1180px]:-mt-[330px]">
        <div className="skeleton aspect-[2/3] w-[124px] shrink-0 rounded-xl min-[701px]:w-[240px] min-[1180px]:w-[300px]" />
        <div className="flex-1 space-y-4 pt-[40px] min-[1180px]:pt-[150px]">
          <div className="skeleton h-12 w-2/3 rounded" />
          <div className="skeleton h-5 w-1/3 rounded" />
          <div className="skeleton h-16 w-full rounded-2xl" />
        </div>
      </div>
    </>
  );
}
