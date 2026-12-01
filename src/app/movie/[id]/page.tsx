import type { Metadata } from "next";
import { titleMetadata } from "@/lib/page-title";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { after, connection } from "next/server";
import { Suspense } from "react";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { MovieDetailView, movieThemeOf } from "@/components/movie-detail/movie-detail";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { authEnabled } from "@/lib/auth-config";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { detailsStale, ensureMovieBudgeted, fetchRatingsOnDemand, ratingsWanted, runOnce } from "@/sync/ondemand";
import { syncMovie } from "@/sync/run";
import { applyHideRatings, parseFilters } from "@/lib/movie-filters";
import { getCountry } from "@/lib/country-db";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { getMovieDetail, getSimilarMovies } from "@/lib/movies-query";
import { movieFirstRelease } from "@/lib/title-country-sql";
import { getMovieExtras } from "@/lib/tmdb-extras";
import { getTmdbRelatedIds } from "@/lib/tmdb-similar";
import { getDefaults } from "@/lib/user-prefs";
import { isNotInterested } from "@/lib/not-interested";
import { getTitle, getTitleStates } from "@/lib/titles";
import { FriendsOnTitle } from "@/components/social/friends-on-title";
import { ListsWithMovie } from "@/components/lists/lists-with-movie";
import { listsWithMovie } from "@/lib/lists";
import { SeriesLine, SeriesSection } from "@/components/movie-detail/series";
import { getSeriesView } from "@/lib/series-view";
import { searchNotInterested } from "@/lib/search-not-interested";
import { fetchAndStoreCollection } from "@/sync/collections";
import { getPrivacy } from "@/lib/profile";
import { getFriendsOnTitle } from "@/lib/social-queries";

export async function generateMetadata({ params }: PageProps<"/movie/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d{1,8}$/.test(id)) return titleMetadata(null);
  const [m] = await db
    .select({ name: schema.movies.title, date: movieFirstRelease, overview: schema.movies.overview, backdropPath: schema.movies.backdropPath, posterPath: schema.movies.posterPath })
    .from(schema.movies)
    .where(eq(schema.movies.tmdbId, Number(id)))
    .catch(() => []);
  return titleMetadata(m ?? null);
}

/** Movies we've never seen are fetched from TMDB on first view: at most this many new ones per minute per IP (per server instance). */
const newMovieLimiter = createLimiter(20, 60_000);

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
  // Digits only (no "1e3", no signs or decimals), at most 8 of them.
  if (!/^\d{1,8}$/.test(raw)) notFound();
  const id = Number(raw);
  if (id <= 0) notFound();

  // Same review-count thresholds as the list (my defaults), so faded scores match.
  // Spoiler-free users ("Hide ratings"): no scores, no other people's stars or reviews anywhere on this page.
  const [{ prefs, user }, hide, country] = await Promise.all([getDefaults(), getHideRatings(), getCountry()]);
  const f = applyHideRatings(parseFilters(prefs), hide);
  // Any TMDB movie opens: one we don't have yet is fetched now (a normal `movies` row; it is only *listed* if it passes the usual rules).
  const known = (await db.select({ id: schema.movies.tmdbId }).from(schema.movies).where(eq(schema.movies.tmdbId, id))).length > 0;
  if (!known) {
    if (!newMovieLimiter.hit(clientIp(await headers()))) return <SlowDown />;
    const got = await ensureMovieBudgeted(db, id);
    if (got === "missing") notFound();
    if (got === "budget") return <SlowDown busy />;
  }
  const [movie, extras, related] = await Promise.all([
    getMovieDetail(db, id, f, country),
    getMovieExtras(id).catch(() => null),
    getTmdbRelatedIds(id).catch(() => ({ recommended: [], similar: [] })),
  ]);
  if (!movie || movie.adult) notFound();

  // After the page is sent: refresh stale TMDB details, and look the scores up on MDBList (own small daily budget). Never blocks the page.
  const stale = detailsStale(movie);
  const wantRatings = ratingsWanted({ fetchedAt: movie.ratingsFetchedAt, nextRefreshAt: movie.ratingsNextRefreshAt });
  if (stale || wantRatings) {
    after(async () => {
      try {
        if (stale) await runOnce(`details:${id}`, () => syncMovie(db, id));
        if (wantRatings && process.env.MDBLIST_API_KEY) await runOnce(`ratings:${id}`, async () => void (await fetchRatingsOnDemand(db, id)));
      } catch (err) {
        console.error(`background refresh failed for movie ${id}:`, err instanceof Error ? err.message : err);
      }
    });
  }
  // The series it belongs to: TMDB's own answer (cached a day) beats our stored id, which is only filled as the sync re-checks movies.
  const liveCollection = extras && extras.collectionId !== undefined ? extras.collectionId : undefined;
  const collectionId = liveCollection !== undefined ? liveCollection : movie.collectionId;
  const series = await getSeriesView({ movieId: id, collectionId, userId: user?.id ?? null, thresholds: f, country }).catch((err) => {
    console.error(`series failed for movie ${id}:`, err instanceof Error ? err.message : err);
    return null;
  });
  if (liveCollection !== undefined && liveCollection !== movie.collectionId) {
    after(async () => {
      await db.update(schema.movies).set({ collectionId: liveCollection, collectionCheckedAt: new Date() }).where(eq(schema.movies.tmdbId, id)).catch(() => {});
    });
  }
  if (series?.stale) {
    const cid = series.collectionId;
    after(() => runOnce(`collection:${cid}`, async () => void (await fetchAndStoreCollection(db, cid).catch(() => null))));
  }
  // First view of a movie with no scores at all: they arrive in a few seconds, so look again once.
  const ratingsPending = !hide && !movie.ratingsFetchedAt && !!process.env.MDBLIST_API_KEY;
  // Movies you can watch now: TMDB's picks that we list, then the closest by genre.
  const similar = await getSimilarMovies(db, { tmdbId: id, originalLanguage: movie.originalLanguage, genreIds: movie.genreIds }, related, f, country, 8, user?.id).catch(() => []);

  const saved: Record<number, ClientTitle> = {};
  if (user) {
    const [mine, others] = await Promise.all([getTitle(db, user.id, id).catch(() => null), getTitleStates(db, user.id, similar.map((m) => m.tmdbId)).catch(() => ({}))]);
    Object.assign(saved, series?.states, others);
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
  // Also which parts of its series I marked Not interested (the series row keeps them, with the marker).
  const [social, privacy, skipped, skippedParts] = user
    ? await Promise.all([
        getFriendsOnTitle(db, user.id, id, "movie", { hideRatings: hide }).catch(() => null),
        getPrivacy(db, user.id).catch(() => null),
        isNotInterested(db, user.id, "movie", id).catch(() => false),
        searchNotInterested(user.id, series?.parts.map((p) => p.item.tmdbId) ?? [], []),
      ])
    : [null, null, false, []];
  // Lists that hold this movie and that I may see (mine, shared with me, friends', public).
  const withMovie = await listsWithMovie(db, user?.id ?? null, id).catch(() => []);
  // "My services" (my defaults) sort first in Where to watch.
  const view = (
    <MovieDetailView
      country={country}
      movie={movie}
      extras={extras}
      similar={similar}
      mine={f.services}
      ratingsPending={ratingsPending}
      friends={social ? <FriendsOnTitle entries={social.entries} average={social.average} reviewsHidden={hide} /> : undefined}
      lists={<ListsWithMovie lists={withMovie} />}
      series={series ? <SeriesSection series={series} /> : undefined}
      seriesLine={series ? <SeriesLine series={series} /> : undefined}
      friendsAverage={social?.average}
      defaultReviewVisibility={privacy?.defaultReviewVisibility}
    />
  );
  return (
    <>
      <SiteHeader overlay accent={movieThemeOf(movie).vars["--accent"]} />
      <main>
        {authEnabled() ? (
          <TitlesProvider initial={saved} signedIn={!!user} hideRatings={hide} notInterested={skipped ? [id, ...skippedParts] : skippedParts}>
            {view}
          </TitlesProvider>
        ) : (
          view
        )}
      </main>
    </>
  );
}

function SlowDown({ busy = false }: { busy?: boolean }) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex flex-col items-center py-24 text-center">
        <h1 className="font-serif text-5xl leading-none">{busy ? "Busy day." : "Easy there."}</h1>
        <p className="mt-4 max-w-sm text-fg-2">{busy ? "We’ve looked up a lot of new movies today. Try this one again tomorrow." : "You’re opening a lot of new movies at once. Give it a minute and try again."}</p>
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
