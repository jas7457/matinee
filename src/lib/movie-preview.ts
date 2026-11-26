import "server-only";
import { cacheLife } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { todayUS } from "./format";
import { DEFAULT_THRESHOLDS, parseFilters } from "./movie-filters";
import { heroStatusText, releaseStatus, searchStatusFromTmdb, type ReleaseStatus } from "./movie-status";
import { getMovieDetail } from "./movies-query";
import { summarizeFriends, type PreviewMe, type PreviewPublic } from "./preview";
import { getFriendsOnTitle } from "./social-queries";
import { getMovie, TmdbError } from "./tmdb";
import { getMovieExtras } from "./tmdb-extras";
import { isYoutubeKey } from "./trailer";
import { getDefaults } from "./user-prefs";

const statusKind = (s: ReleaseStatus): PreviewPublic["status"] => (s.kind === "streaming" ? "streaming" : s.kind);

/**
 * What the hover preview shows for a movie, the same for everybody (so it may be cached and shared): our own data for movies in
 * our database, plus the TMDB extras the movie page already uses (cast, director, tagline, certification; cached a day). A movie we
 * don't hold gets only what TMDB gives. null = no such movie (or adult). Never reads cookies, headers or the session.
 * No MDBList / Streaming Availability calls.
 */
export async function getPreviewPublic(id: number): Promise<PreviewPublic | null> {
  "use cache";
  cacheLife({ stale: 120, revalidate: 600, expire: 3600 });
  const today = todayUS();
  const [movie, extras, [row]] = await Promise.all([
    getMovieDetail(db, id, DEFAULT_THRESHOLDS),
    getMovieExtras(id).catch(() => null),
    db.select({ trailerKey: schema.movies.trailerKey }).from(schema.movies).where(eq(schema.movies.tmdbId, id)),
  ]);
  const people = {
    directors: (extras?.directors ?? []).slice(0, 2).map((p) => p.name),
    cast: (extras?.cast ?? []).slice(0, 3).map((p) => p.name),
  };

  if (movie) {
    if (movie.adult) return null;
    const status = releaseStatus({
      offerTypes: movie.where.map((g) => (g.type === "stream" ? "flatrate" : g.type)),
      usTheatricalDate: movie.usTheatricalDate,
      usDigitalDate: movie.usDigitalDate,
      usPhysicalDate: movie.usPhysicalDate,
      mdblistDigitalDate: movie.mdblistDigitalDate,
      tmdbReleaseDate: extras?.releaseDate ?? null,
      inTheaters: movie.inTheaters,
      upcomingHome: movie.upcomingHome,
      today,
    });
    const hasScores = [movie.tomatometer, movie.popcornmeter, movie.imdb].some((s) => s.value !== null) || movie.metacritic.value !== null || movie.letterboxd.value !== null;
    const trailerKey = [extras?.trailerKey, row?.trailerKey].find((k) => isYoutubeKey(k)) ?? null;
    return {
      id,
      known: true,
      title: movie.title,
      year: yearOf(movie.usTheatricalDate ?? movie.homeReleaseDate ?? extras?.releaseDate),
      runtime: movie.runtime,
      certification: extras?.certification ?? null,
      genres: movie.genres.slice(0, 3),
      tagline: extras?.tagline ?? null,
      overview: movie.overview,
      backdropPath: movie.backdropPath,
      posterPath: movie.posterPath,
      posterColor: movie.posterColor,
      trailerKey,
      ...people,
      scores: hasScores
        ? {
            tomatometer: { value: movie.tomatometer.value, count: movie.tomatometer.count },
            popcornmeter: { value: movie.popcornmeter.value, count: movie.popcornmeter.count },
            imdb: { value: movie.imdb.value, count: movie.imdb.count },
            metacritic: movie.metacritic,
            letterboxd: movie.letterboxd,
          }
        : null,
      where: movie.where,
      status: statusKind(status),
      arrival: status.kind === "coming" ? heroStatusText(status) : null,
    };
  }

  // Not in our database (a person page's TMDB-only card): what TMDB gives, nothing of ours.
  const t = await getMovie(id).catch((err) => {
    if (err instanceof TmdbError && err.status === 404) return null;
    throw err;
  });
  if (!t || t.adult) return null;
  const release = /^\d{4}-\d{2}-\d{2}$/.test(t.release_date ?? "") ? t.release_date! : null;
  const status = searchStatusFromTmdb(release, today);
  return {
    id,
    known: false,
    title: t.title,
    year: yearOf(release),
    runtime: t.runtime || null,
    certification: extras?.certification ?? null,
    genres: (t.genres ?? []).slice(0, 3).map((g) => g.name),
    tagline: extras?.tagline ?? null,
    overview: t.overview?.trim() || null,
    backdropPath: t.backdrop_path ?? null,
    posterPath: t.poster_path ?? null,
    posterColor: null,
    trailerKey: [extras?.trailerKey, row?.trailerKey].find((k) => isYoutubeKey(k)) ?? null,
    ...people,
    scores: null,
    where: [],
    status: statusKind(status),
    arrival: status.kind === "coming" ? heroStatusText(status) : null,
  };
}

const yearOf = (d: string | null | undefined) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);

/**
 * The viewer's part of the preview: their default services, review-count minimums and what their friends did with the movie
 * (each friend's own visibility rules apply, see getFriendsOnTitle). Computed per request from the session: never cache this publicly.
 * The viewer's own shelf and rating are already in the browser (TitlesProvider), so they're not repeated here.
 */
export async function getPreviewMe(id: number, mediaType: "movie" | "tv" = "movie"): Promise<PreviewMe> {
  const { prefs, user } = await getDefaults();
  const f = parseFilters(prefs);
  const social = user ? await getFriendsOnTitle(db, user.id, id, mediaType).catch(() => null) : null;
  return {
    signedIn: !!user,
    services: f.services,
    thresholds: { minCritics: f.minCritics, minAudience: f.minAudience, minVotes: f.minVotes },
    friends: social ? summarizeFriends(social.entries, social.average) : null,
  };
}
