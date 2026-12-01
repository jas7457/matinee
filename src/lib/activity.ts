import { and, asc, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { movieFirstRelease } from "./title-country-sql";
import { ACTIVITY_MAX, type ActivityTitle } from "./activity-view";
import { isBlockedEitherWay, relationState, toRelation } from "./friends";
import type { CountryCode } from "./countries";
import { loadGenresAndWhere, getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import type { Relation } from "./social";
import { canSee } from "./social";
import { showAsMovie } from "./show-as-movie";
import { getShowsByIds, loadShowGenresAndWhere, type ShowItem } from "./shows-query";
import { titleKey } from "./title-key";
import type { Shelf } from "./shelves";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { movies, shows, userTitles: ut, ratings, showRatings, movieGenres, genres, showGenres, tvGenres, userSettings, titleCountry } = schema;

/**
 * How `viewerId` stands to `ownerId`'s shelves, decided HERE (not by the caller): `relation` (self / friend / none) and whether the owner's
 * `shelves_visibility` lets this viewer see shelves, ratings and their dates at all. A block either way sees nothing (the profile page is a
 * 404 before this, so this is defence in depth). Mine: no queries.
 */
export async function activityAccess(db: Db, viewerId: string, ownerId: string): Promise<{ relation: Relation; visible: boolean }> {
  if (viewerId === ownerId) return { relation: "self", visible: true };
  const [blocked, state, [settings]] = await Promise.all([
    isBlockedEitherWay(db, viewerId, ownerId),
    relationState(db, viewerId, ownerId),
    db.select({ v: userSettings.shelvesVisibility }).from(userSettings).where(eq(userSettings.userId, ownerId)),
  ]);
  const relation = toRelation(state);
  return { relation, visible: !blocked && canSee(settings?.v ?? "friends", relation) };
}

/** A title we hold a row for (a movie; a show that is not adult): the rule of the rows AND of the counts, so a header number matches its list. */
const holdsTitle = () => or(and(eq(ut.mediaType, "movie"), isNotNull(movies.tmdbId)), and(eq(ut.mediaType, "tv"), isNotNull(shows.tmdbId), eq(shows.adult, false)));

/** A title for the card grid: the light row plus the card data of a movie (a show in movie shape too) and the real show item of a TV show. */
export type ActivityEntry = ActivityTitle & { movie: MovieItem; show?: ShowItem };

export type ActivityOptions = {
  /** Most titles read, newest move first (default `ACTIVITY_MAX`). */
  max?: number;
  /** Also read which services each title is on (needed only for "On my services"). */
  services?: boolean;
  /** Whose availability and release dates: the viewer's country. */
  country: CountryCode;
};

/**
 * ONE light read of a person's titles for the activity browser (Library = mine, profile = a friend's): every shelf, movies and shows
 * together, most recently moved first, capped at `ACTIVITY_MAX`. Titles we hold no row for are left out IN SQL (so the cap and the counts
 * agree with what can be listed). Each row has only what filtering, sorting and counting need (ids, status, dates, rating, title, genres,
 * runtime, scores that count, release / streaming date, optionally service keys): the cards of the titles on screen come from
 * `hydrateActivity`. Privacy is decided here, once: `activityAccess` derives the relation and the visibility from the two people (nothing
 * unless the shelves are visible to this viewer); `hasReview` is true only for a review the viewer may read (a private review never shows,
 * not even as a flag, a filter result or a count); the review TEXT is never read; `nowStreaming` only for the owner themselves.
 */
export async function loadActivity(db: Db, viewerId: string, ownerId: string, t: Thresholds, opts: ActivityOptions): Promise<ActivityTitle[]> {
  const access = await activityAccess(db, viewerId, ownerId);
  if (!access.visible) return [];
  const rows = await db
    .select({
      mediaType: ut.mediaType,
      tmdbId: ut.tmdbId,
      status: ut.status,
      addedAt: ut.addedAt,
      statusChangedAt: ut.statusChangedAt,
      watchedAt: ut.watchedAt,
      rating: ut.rating,
      ratedAt: ut.ratedAt,
      hasReview: sql<boolean>`${ut.review} is not null`,
      reviewVisibility: ut.reviewVisibility,
      availableAtAdd: ut.availableAtAdd,
      notifiedAt: ut.notifiedAt,
      movieTitle: movies.title,
      first: sql<string | null>`coalesce(${titleCountry.firstReleaseDate}, ${movieFirstRelease})`,
      sortTitle: movies.sortTitle,
      home: titleCountry.homeReleaseDate,
      soon: titleCountry.upcomingHomeDate,
      runtime: movies.runtime,
      rtCritic: ratings.rtCritic,
      rtCriticCount: ratings.rtCriticCount,
      rtAudience: ratings.rtAudience,
      rtAudienceCount: ratings.rtAudienceCount,
      imdbRating: ratings.imdbRating,
      imdbVotes: ratings.imdbVotes,
      showName: shows.name,
      showFirst: shows.firstAirDate,
      showSort: shows.sortName,
      showLatest: shows.latestSeasonAirDate,
      showRuntime: shows.episodeRunTime,
      sCritic: showRatings.rtCritic,
      sCriticCount: showRatings.rtCriticCount,
      sAudience: showRatings.rtAudience,
      sAudienceCount: showRatings.rtAudienceCount,
      sImdb: showRatings.imdbRating,
      sImdbVotes: showRatings.imdbVotes,
    })
    .from(ut)
    .leftJoin(movies, and(eq(ut.mediaType, "movie"), eq(movies.tmdbId, ut.tmdbId)))
    .leftJoin(titleCountry, and(eq(ut.mediaType, "movie"), eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, ut.tmdbId), eq(titleCountry.country, opts.country)))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .leftJoin(shows, and(eq(ut.mediaType, "tv"), eq(shows.tmdbId, ut.tmdbId)))
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(and(eq(ut.userId, ownerId), holdsTitle()))
    .orderBy(desc(ut.statusChangedAt), desc(ut.tmdbId), asc(ut.mediaType))
    .limit(opts.max ?? ACTIVITY_MAX);

  const self = access.relation === "self";
  // "Hide ratings": no scores in any row; and somebody else's stars and review flags are not read into the rows at all (my own stay).
  const hide = t.hideRatings === true;
  const theirStarsHidden = hide && !self;
  const idsOf = (m: "movie" | "tv", pick: (r: (typeof rows)[number]) => boolean = () => true) => rows.filter((r) => r.mediaType === m && pick(r)).map((r) => r.tmdbId);
  const movieIds = idsOf("movie");
  const showIds = idsOf("tv");
  // Mine only: a Want-to-watch movie that began streaming after I added it, and is on some service now.
  const streamingCandidate = (r: (typeof rows)[number]) => self && r.mediaType === "movie" && r.status === "want_to_watch" && !r.availableAtAdd && r.notifiedAt !== null;
  const candidateIds = rows.filter(streamingCandidate).map((r) => r.tmdbId);

  const [genresBy, movieWhere, showWhere] = await Promise.all([
    loadGenreNames(db, movieIds, showIds),
    // `where` as the cards show it (live-TV bundles dropped…), so "on my services" answers exactly what the card says.
    movieIds.length && (opts.services || candidateIds.length) ? loadGenresAndWhere(db as never, opts.services ? movieIds : candidateIds, opts.country).then((x) => x.whereFor) : null,
    showIds.length && opts.services ? loadShowGenresAndWhere(db as never, showIds, opts.country).then((x) => x.whereFor) : null,
  ]);
  const keysOf = (where: ((id: number) => { services: { key: string }[] }[]) | null, id: number) => (where ? where(id).flatMap((g) => g.services.map((s) => s.key)) : null);
  const counts = (v: number | null, n: number | null, min: number) => (!hide && v !== null && v !== undefined && (n ?? 0) >= min ? v : null);

  return rows.map((r): ActivityTitle => {
    const tv = r.mediaType === "tv";
    const shared = {
      key: titleKey(r.mediaType, r.tmdbId),
      mediaType: r.mediaType,
      tmdbId: r.tmdbId,
      status: r.status as Shelf,
      addedAt: r.addedAt,
      statusChangedAt: r.statusChangedAt,
      watchedAt: r.watchedAt,
      rating: theirStarsHidden ? null : r.rating,
      ratedAt: r.rating !== null && !theirStarsHidden ? r.ratedAt : null,
      hasReview: !theirStarsHidden && r.hasReview && canSee(r.reviewVisibility, access.relation),
    };
    if (tv) {
      return {
        ...shared,
        title: r.showName ?? "",
        genres: genresBy.get(`tv${r.tmdbId}`) ?? [],
        runtime: r.showRuntime ?? null,
        tomatometer: counts(r.sCritic, r.sCriticCount, t.minCritics),
        popcornmeter: counts(r.sAudience, r.sAudienceCount, t.minAudience),
        imdb: counts(r.sImdb, r.sImdbVotes, t.minVotes),
        serviceKeys: opts.services ? keysOf(showWhere, r.tmdbId) : null,
        firstReleaseDate: r.showFirst ?? null,
        sortTitle: r.showSort ?? "",
        streamDate: r.showLatest ?? r.showFirst ?? null,
        nowStreaming: false,
      };
    }
    return {
      ...shared,
      title: r.movieTitle ?? "",
      genres: genresBy.get(`movie${r.tmdbId}`) ?? [],
      runtime: r.runtime ?? null,
      tomatometer: counts(r.rtCritic, r.rtCriticCount, t.minCritics),
      popcornmeter: counts(r.rtAudience, r.rtAudienceCount, t.minAudience),
      imdb: counts(r.imdbRating, r.imdbVotes, t.minVotes),
      serviceKeys: opts.services ? keysOf(movieWhere, r.tmdbId) : null,
      firstReleaseDate: r.first ?? null,
      sortTitle: r.sortTitle ?? "",
      streamDate: r.home ?? r.soon ?? null,
      nowStreaming: streamingCandidate(r) && (keysOf(movieWhere, r.tmdbId)?.length ?? 0) > 0,
    };
  });
}

/** Genre names (alphabetical) of titles, by `movie<id>` / `tv<id>`: two light queries, no offers. */
async function loadGenreNames(db: Db, movieIds: number[], showIds: number[]): Promise<Map<string, string[]>> {
  const [m, s] = await Promise.all([
    movieIds.length
      ? db.select({ id: movieGenres.movieId, name: genres.name }).from(movieGenres).innerJoin(genres, eq(genres.id, movieGenres.genreId)).where(inArray(movieGenres.movieId, movieIds)).orderBy(asc(genres.name))
      : [],
    showIds.length
      ? db.select({ id: showGenres.showId, name: tvGenres.name }).from(showGenres).innerJoin(tvGenres, eq(tvGenres.id, showGenres.genreId)).where(inArray(showGenres.showId, showIds)).orderBy(asc(tvGenres.name))
      : [],
  ]);
  const out = new Map<string, string[]>();
  const add = (k: string, name: string) => (out.get(k) ?? out.set(k, []).get(k)!).push(name);
  for (const g of m) add(`movie${g.id}`, g.name);
  for (const g of s) add(`tv${g.id}`, g.name);
  return out;
}

/**
 * Card data for the titles that are shown (one page, not the whole set): the movies and shows, in the order of `rows`. A title whose row
 * vanished since the light read is skipped.
 */
export async function hydrateActivity(db: Db, rows: readonly ActivityTitle[], t: Thresholds, country: CountryCode): Promise<ActivityEntry[]> {
  const ids = (m: "movie" | "tv") => rows.filter((r) => r.mediaType === m).map((r) => r.tmdbId);
  const [ms, ss] = await Promise.all([getMoviesByIds(db as never, ids("movie"), t, { country, includeUnlisted: true }), getShowsByIds(db as never, ids("tv"), t, { country, includeUnlisted: true })]);
  const movieBy = new Map(ms.map((m) => [m.tmdbId, m]));
  const showBy = new Map(ss.map((s) => [s.tmdbId, s]));
  return rows.flatMap((r): ActivityEntry[] => {
    if (r.mediaType === "tv") {
      const show = showBy.get(r.tmdbId);
      return show ? [{ ...r, movie: showAsMovie(show), show }] : [];
    }
    const movie = movieBy.get(r.tmdbId);
    return movie ? [{ ...r, movie }] : [];
  });
}

/**
 * Totals the same way the rows are counted (same joins and rules as `loadActivity`, but not capped): titles per shelf and how many carry a
 * rating. For a header number when the list itself isn't loaded (profile tabs other than Shelves). Authorization is the caller's
 * (`getProfileCounts` returns zeros unless the shelves are visible).
 */
export async function activityTotals(db: Db, ownerId: string): Promise<{ shelves: Record<Shelf, number>; rated: number }> {
  const rows = await db
    .select({ status: ut.status, n: sql<number>`count(*)::int`, rated: sql<number>`(count(*) filter (where ${ut.rating} is not null))::int` })
    .from(ut)
    .leftJoin(movies, and(eq(ut.mediaType, "movie"), eq(movies.tmdbId, ut.tmdbId)))
    .leftJoin(shows, and(eq(ut.mediaType, "tv"), eq(shows.tmdbId, ut.tmdbId)))
    .where(and(eq(ut.userId, ownerId), holdsTitle()))
    .groupBy(ut.status);
  const shelves: Record<Shelf, number> = { want_to_watch: 0, watching: 0, watched: 0, stopped: 0 };
  let rated = 0;
  for (const r of rows) {
    shelves[r.status] = r.n;
    rated += r.rated;
  }
  return { shelves, rated };
}
