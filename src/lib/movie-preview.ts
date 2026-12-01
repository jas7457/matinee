import "server-only";
import { cacheLife } from "next/cache";
import { db } from "@/db";
import { REFERENCE_COUNTRY } from "./countries";
import { fmtRuntime } from "./format";
import { DEFAULT_THRESHOLDS, parseFilters } from "./movie-filters";
import { getMovieDetail } from "./movies-query";
import { summarizeFriends, toPublicPreview, type PreviewFull, type PreviewMe, type PreviewPublic } from "./preview";
import { getShowPreviewFull } from "./show-preview";
import { getFriendsOnTitle } from "./social-queries";
import { getMovie, TmdbError } from "./tmdb";
import { getMovieExtras } from "./tmdb-extras";
import { getCountry } from "./country-db";
import { getDefaults } from "./user-prefs";
import { loadHideRatings } from "./hide-ratings-db";

/**
 * What the hover preview shows for a movie, the same for everybody (so it may be cached and shared): our own data for movies in
 * our database (title, backdrop, overview, scores), plus the certification from the movie page's TMDB extras (cached a day). A movie we
 * don't hold gets only what TMDB gives (no scores). null = no such movie (or adult). Never reads cookies, headers or the session.
 * No MDBList / Streaming Availability calls.
 */
export async function getPreviewPublic(id: number): Promise<PreviewPublic | null> {
  const full = await getPreviewFull(id);
  return full ? toPublicPreview(full) : null;
}

/** The cached full payload (scores included): only `getPreviewPublic` (which cuts the scores) and `getPreviewMe` (which adds them for viewers who may see them) read it. */
async function getPreviewFull(id: number): Promise<PreviewFull | null> {
  "use cache";
  cacheLife({ stale: 120, revalidate: 600, expire: 3600 });
  const [movie, extras] = await Promise.all([getMovieDetail(db, id, DEFAULT_THRESHOLDS, REFERENCE_COUNTRY), getMovieExtras(id).catch(() => null)]);

  if (movie) {
    if (movie.adult) return null;
    const hasScores = [movie.tomatometer, movie.popcornmeter, movie.imdb].some((s) => s.value !== null);
    return {
      id,
      title: movie.title,
      ...metaParts(yearOf(movie.usTheatricalDate ?? movie.homeReleaseDate ?? extras?.releaseDate), movie.runtime, movie.genres, certifications(extras, movie.certification)),
      overview: movie.overview,
      backdropPath: movie.backdropPath,
      posterPath: movie.posterPath,
      posterColor: movie.posterColor,
      scores: hasScores
        ? {
            tomatometer: { value: movie.tomatometer.value, count: movie.tomatometer.count },
            popcornmeter: { value: movie.popcornmeter.value, count: movie.popcornmeter.count },
            imdb: { value: movie.imdb.value, count: movie.imdb.count },
          }
        : null,
    };
  }

  // Not in our database (a person page's TMDB-only card): what TMDB gives, nothing of ours.
  const t = await getMovie(id).catch((err) => {
    if (err instanceof TmdbError && err.status === 404) return null;
    throw err;
  });
  if (!t || t.adult) return null;
  const release = /^\d{4}-\d{2}-\d{2}$/.test(t.release_date ?? "") ? t.release_date! : null;
  return {
    id,
    title: t.title,
    ...metaParts(yearOf(release), t.runtime || null, (t.genres ?? []).map((g) => g.name), certifications(extras, null)),
    overview: t.overview?.trim() || null,
    backdropPath: t.backdrop_path ?? null,
    posterPath: t.poster_path ?? null,
    posterColor: null,
    scores: null,
  };
}

/** "1999", "2h 19m", "Drama, Thriller" (the age rating is placed by the viewer's country: `previewMeta`), and where it goes. */
const metaParts = (year: number | null, runtime: number | null, genres: string[], certs: Record<string, string>) => {
  const head = [year, fmtRuntime(runtime)].filter((b): b is string | number => !!b).map(String);
  const rest = genres.slice(0, 2).join(", ");
  return { meta: rest ? [...head, rest] : head, certifications: certs, certAt: head.length };
};

/** Every country's age rating we know: TMDB's live answer for each, the stored reference-country one as the fallback for itself. */
const certifications = (extras: Awaited<ReturnType<typeof getMovieExtras>> | null, stored: string | null): Record<string, string> => ({
  ...(extras?.certifications ?? {}),
  ...(extras?.certifications?.[REFERENCE_COUNTRY] ? {} : (extras?.certification ?? stored) ? { [REFERENCE_COUNTRY]: (extras?.certification ?? stored)! } : {}),
});

const yearOf = (d: string | null | undefined) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);

/**
 * The viewer's part of the preview: their review-count minimums and what their friends did with the title
 * (each friend's own visibility rules apply, see getFriendsOnTitle). Computed per request from the session: never cache this publicly.
 * The viewer's own shelf and rating are already in the browser (TitlesProvider), so they're not repeated here.
 */
export async function getPreviewMe(id: number, mediaType: "movie" | "tv" = "movie"): Promise<PreviewMe> {
  const { prefs, user } = await getDefaults();
  const f = parseFilters(prefs);
  // Spoiler-free: friends are named by shelf only, never by a rating.
  const hide = user ? await loadHideRatings(db, user.id).catch(() => true) : false;
  // The scores ride on this per-viewer answer (never on the public one): a spoiler-free account doesn't even read them.
  const full = hide ? null : await (mediaType === "tv" ? getShowPreviewFull(id) : getPreviewFull(id)).catch(() => null);
  const social = user ? await getFriendsOnTitle(db, user.id, id, mediaType, { hideRatings: hide }).catch(() => null) : null;
  return {
    country: await getCountry(),
    scores: full?.scores ?? null,
    thresholds: { minCritics: f.minCritics, minAudience: f.minAudience, minVotes: f.minVotes },
    friends: social ? summarizeFriends(social.entries, social.average) : null,
  };
}
