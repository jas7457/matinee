import "server-only";
import { and, asc, type AnyColumn, desc, eq, exists, gte, inArray, isNotNull, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@/db/schema";
import { addDays, homeChipLabel, theatricalChip } from "./format";
import { hasTrustedScoreCond, RECENT_THEATRICAL_DAYS } from "./reviewed-sql";
import { outLabel, soonChip } from "./coming-soon";
import { soonCondCountry, soonDateColumnCountry } from "./soon-sql";
import { REFERENCE_COUNTRY, todayIn, type CountryCode } from "./countries";
import { tcOn } from "./title-country-sql";
import type { MovieFilters, Scope, WatchType } from "./movie-filters";
import { safeColor, safePalette, type PosterPalette } from "./poster-color";
import { isYoutubeKey } from "./trailer";
import { pickSimilar } from "./similar";
import { arrivalDay } from "./smart-list";
import { brandColorFor, FREE_SERVICE_KEYS } from "./services";
import { pickWatchUrl } from "./watch-links";
import { notInterestedCond } from "./not-interested";
import { HIDDEN_SCORE } from "./hide-ratings";

const { movies, ratings, availability, providers, services, genres, movieGenres, watchLinks, titleCountry } = schema;

type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;

export const PAGE_SIZE = 24;

export type ScoreView = {
  value: number | null;
  count: number | null;
  /** Has a score, but its count is under the threshold: show faded, treat as no score. */
  faded: boolean;
  /** "Hide ratings": this user sees no scores at all (not even "No scores yet"); the cards draw nothing. */
  hidden?: true;
};

export type WhereGroup = {
  type: "stream" | "free" | "rent" | "buy";
  services: {
    key: string;
    name: string;
    logoPath: string | null;
    /** Where the logo links: the movie's page on that service, else TMDB's JustWatch-powered "where to watch" page. */
    url: string;
    /** `url` is a direct link to the service (not the TMDB fallback). */
    direct: boolean;
  }[];
};

/** Coming soon: the date that matters on this page ("Fri Dec 5" chip, week group) and, on At Home, the service when it's known. */
export type SoonInfo = {
  kind: "theaters" | "home";
  date: string;
  /** Poster chip: "Tomorrow", "In 3 days", "Fri Dec 5"; "Out today" / "Out Nov 24" when the date has come but it hasn't arrived. */
  chip: string;
  /** The date is today or past: it hasn't arrived yet (not in theaters / on a service), shown for a few days ("Out today"). */
  out: boolean;
  /** "Out today" / "Out Nov 24 · arriving on services" (full text for tooltips and sub-lines) when `out`. */
  outText: string | null;
  /** Only a service TMDB names for the date (a streaming premiere); null = plain digital (rent / buy). */
  service: { key: string; name: string; logoPath: string | null } | null;
  /** The date is the reference country's (this country has none announced): the UI marks it. Never true for the US. */
  fallback: boolean;
};

export type MovieItem = {
  tmdbId: number;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  /** Dominant poster color ("#rrggbb"): tints hovers and glows. */
  posterColor: string | null;
  /** The poster's vivid accent ("#rrggbb", from its palette): the browse pages' background glow (PosterGlow) reads it. */
  posterAccent?: string | null;
  /** YouTube id of its trailer (null: none known): the card shows a ▶ only when set. */
  trailerKey: string | null;
  overview: string | null;
  runtime: number | null;
  usTheatricalDate: string | null;
  homeReleaseDate: string | null;
  /** The day it arrived at home / in theaters for a smart list's "New": the later of the date above and the day our sync first saw it there (`arrivalSql`). */
  homeArrival?: string | null;
  theatersArrival?: string | null;
  /** Poster chip text, computed on the server so it never disagrees with the browser's clock: "Today", "3 days ago", "Nov 20". */
  homeLabel: string;
  /** `homeReleaseDate` (and so `homeLabel`) is the reference country's date because this country has none: the UI marks it. Never true for the US. */
  homeFallback: boolean;
  /** This country has no theatrical date of its own, but the reference country does: the film played in theaters (so "streaming only" / "straight to streaming" would be false). */
  theatricalElsewhere?: boolean;
  /** Same, for the theatrical date (Theaters page): "Today", "3 days ago", "Opened Nov 20". */
  theatersLabel: string;
  /** Available on a US service right now (the Theaters page marks these "Also at home"). */
  atHome: boolean;
  genres: string[];
  tomatometer: ScoreView;
  popcornmeter: ScoreView;
  imdb: ScoreView;
  where: WhereGroup[];
  /** Set only on the Coming soon views. */
  soon?: SoonInfo | null;
};

export type MoviePage = { items: MovieItem[]; hasMore: boolean };

/** Score only counts when its review count reaches the threshold. */
function effective(score: AnyColumn, count: AnyColumn, min: number) {
  return sql<number | null>`case when coalesce(${count}, 0) >= ${min} then ${score} end`;
}

/**
 * Browse pages hide a movie none of whose scores has enough reviews (`hasTrustedScoreCond`, "any score" rule with the viewer's three minimums).
 * Not for Coming soon (nothing has reviews yet). In theaters, a film released in the last 14 days stays (its first reviews are still coming in).
 */
export function reviewedCond(t: Pick<MovieFilters, "minCritics" | "minAudience" | "minVotes">, scope: Scope, country: CountryCode): SQL | undefined {
  const trusted = hasTrustedScoreCond({ critic: ratings.rtCritic, criticCount: ratings.rtCriticCount, audience: ratings.rtAudience, audienceCount: ratings.rtAudienceCount, imdb: ratings.imdbRating, imdbVotes: ratings.imdbVotes }, t);
  if (!trusted || scope !== "theaters") return trusted;
  // "Opened in the last 14 days": the theatrical date, else the day the film was first seen in theaters (a row whose date TMDB doesn't have yet).
  return or(trusted, gte(sql`coalesce(${titleCountry.theatricalDate}, ${titleCountry.inTheatersSince})`, addDays(todayIn(country), -RECENT_THEATRICAL_DAYS)));
}

export function scoreView(value: number | null | undefined, count: number | null | undefined, min: number, hide = false): ScoreView {
  // Spoiler-free: the number never leaves the query layer.
  if (hide) return HIDDEN_SCORE;
  if (value === null || value === undefined) return { value: null, count: count ?? null, faded: false };
  return { value, count: count ?? null, faded: (count ?? 0) < min };
}

export type Thresholds = { minCritics: number; minAudience: number; minVotes: number; /** "Hide ratings": leave every score out of what is returned. */ hideRatings?: boolean };

/** "How you watch" → the availability types in the DB. */
function dbTypesOf(f: MovieFilters) {
  const out = new Set<string>();
  for (const t of f.types) {
    if (t === "subscription") out.add("flatrate");
    else if (t === "free") {
      out.add("free");
      out.add("ads");
    } else out.add(t);
  }
  return out;
}

/** The date column a Coming soon view lists by: the announced US theatrical date (In Theaters) or home date (At Home). */

/**
 * "How you watch" on At Home → Coming soon: the kind of arrival. A streaming premiere on a known subscription service is
 * Subscription; one on a free service (Tubi, Pluto TV, The Roku Channel) is Free; a plain digital release (no service named) is
 * Rent / Buy. Several chosen types match any of them.
 */
export function soonTypeCond(types: WatchType[]): SQL | undefined {
  if (!types.length) return undefined;
  const parts: SQL[] = [];
  if (types.includes("subscription")) parts.push(and(isNotNull(titleCountry.upcomingHomeService), notInArray(titleCountry.upcomingHomeService, [...FREE_SERVICE_KEYS]))!);
  if (types.includes("free")) parts.push(inArray(titleCountry.upcomingHomeService, [...FREE_SERVICE_KEYS]));
  if (types.includes("rent") || types.includes("buy")) parts.push(isNull(titleCountry.upcomingHomeService));
  return or(...parts);
}

/**
 * Coming soon: movies with an announced date after today (the sync stores one only for notable movies). The same filters as
 * Now apply: genre, language, scores (early festival / press scores, with the review-count minimums). On At Home the services
 * filter applies when the service is known (a streaming premiere; a plain digital date shows for everyone) and "how you watch"
 * maps to the kind of arrival (see `soonTypeCond`).
 */
function soonConds(db: AnyDb, f: MovieFilters, opts: { skipServices?: boolean; scope?: Scope; country: CountryCode }): (SQL | undefined)[] {
  const scope = opts.scope ?? "home";
  const conds: (SQL | undefined)[] = [soonCondCountry(scope, todayIn(opts.country))];
  if (scope === "home" && !opts.skipServices && f.services.length) {
    conds.push(or(isNull(titleCountry.upcomingHomeService), inArray(titleCountry.upcomingHomeService, f.services)));
  }
  if (scope === "home") conds.push(soonTypeCond(f.types));
  if (f.genres.length) {
    conds.push(exists(db.select({ one: sql`1` }).from(movieGenres).where(and(eq(movieGenres.movieId, movies.tmdbId), inArray(movieGenres.genreId, f.genres)))));
  }
  if (f.languages.length) conds.push(inArray(movies.originalLanguage, f.languages));
  conds.push(lengthCond(f));
  if (f.minRt !== null) conds.push(gte(effective(ratings.rtCritic, ratings.rtCriticCount, f.minCritics), f.minRt));
  if (f.minPop !== null) conds.push(gte(effective(ratings.rtAudience, ratings.rtAudienceCount, f.minAudience), f.minPop));
  if (f.minImdb !== null) conds.push(gte(effective(ratings.imdbRating, ratings.imdbVotes, f.minVotes), f.minImdb));
  return conds;
}

/**
 * "Released": the year range of the movie's FIRST US release (theatrical, digital or physical), inclusive. At Home → Now only
 * (Coming soon and In Theaters are about new releases). The default is any year (no condition).
 */
/** "Length": runtime at most `maxLen` minutes; an unknown runtime doesn't pass (when no length is set there is no condition at all). */
export function lengthCond(f: Pick<MovieFilters, "maxLen">): SQL | undefined {
  return f.maxLen === null ? undefined : sql`${movies.runtime} <= ${f.maxLen}`;
}

export function releasedCond(f: Pick<MovieFilters, "releasedFrom" | "releasedTo">): SQL | undefined {
  const parts: SQL[] = [];
  if (f.releasedFrom !== null) parts.push(sql`${titleCountry.firstReleaseDate} >= ${`${f.releasedFrom}-01-01`}`);
  if (f.releasedTo !== null) parts.push(sql`${titleCountry.firstReleaseDate} <= ${`${f.releasedTo}-12-31`}`);
  return parts.length ? and(...parts) : undefined;
}

/**
 * WHERE conditions for a filter set. `skipServices`: ignore the services filter (for per-service counts). `userId`: the signed-in user, whose
 * "Not interested" titles are left out (one anti-join, see notInterestedCond); signed out adds nothing.
 */
function filterConds(db: AnyDb, f: MovieFilters, opts: { skipServices?: boolean; scope?: Scope; userId?: string | null; country: CountryCode }): (SQL | undefined)[] {
  const conds = baseFilterConds(db, f, opts);
  if (opts.userId) conds.push(notInterestedCond(opts.userId, "movie", movies.tmdbId));
  return conds;
}

function baseFilterConds(db: AnyDb, f: MovieFilters, opts: { skipServices?: boolean; scope?: Scope; country: CountryCode }): (SQL | undefined)[] {
  const theaters = opts.scope === "theaters";
  if (f.when === "soon") return soonConds(db, f, opts);
  const critic = effective(ratings.rtCritic, ratings.rtCriticCount, f.minCritics);
  const audience = effective(ratings.rtAudience, ratings.rtAudienceCount, f.minAudience);
  const imdb = effective(ratings.imdbRating, ratings.imdbVotes, f.minVotes);

  // Theaters: what the theaters step flagged (no services / "how you watch" there).
  const conds: (SQL | undefined)[] = [theaters ? eq(titleCountry.inTheaters, true) : eq(titleCountry.isListed, true), theaters ? undefined : releasedCond(f)];

  // Availability: services and "how you watch" must match the same offer.
  const dbTypes = dbTypesOf(f);
  const svcs = opts.skipServices ? [] : f.services;
  if (!theaters && (svcs.length || dbTypes.size)) {
    conds.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(availability)
          .innerJoin(providers, eq(providers.id, availability.providerId))
          .where(
            and(
              eq(availability.movieId, movies.tmdbId),
              eq(availability.country, opts.country),
              svcs.length ? inArray(providers.serviceKey, svcs) : undefined,
              dbTypes.size ? inArray(availability.type, [...dbTypes] as never[]) : undefined,
            ),
          ),
      ),
    );
  }
  if (f.genres.length) {
    conds.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(movieGenres)
          .where(and(eq(movieGenres.movieId, movies.tmdbId), inArray(movieGenres.genreId, f.genres))),
      ),
    );
  }
  if (f.languages.length) conds.push(inArray(movies.originalLanguage, f.languages));
  conds.push(lengthCond(f), reviewedCond(f, opts.scope ?? "home", opts.country));
  if (f.minRt !== null) conds.push(gte(critic, f.minRt));
  if (f.minPop !== null) conds.push(gte(audience, f.minPop));
  if (f.minImdb !== null) conds.push(gte(imdb, f.minImdb));
  return conds;
}

/** The day a movie arrived on a page, for "New since you last looked": `greatest(home date, first seen available)` at home, `greatest(theatrical date, in theaters since)` in theaters (same rule as `arrivalDay` in the cards). */
export const arrivalSql = (scope: Scope) => (scope === "theaters" ? sql`greatest(${titleCountry.theatricalDate}, ${titleCountry.inTheatersSince})` : sql`greatest(${titleCountry.homeReleaseDate}, ${titleCountry.firstSeenAvailable})`);

export const ITEM_COLUMNS = {
  tmdbId: movies.tmdbId,
  title: movies.title,
  posterPath: movies.posterPath,
  backdropPath: movies.backdropPath,
  posterColor: movies.posterColor,
  posterPalette: movies.posterPalette,
  trailerKey: movies.trailerKey,
  overview: movies.overview,
  runtime: movies.runtime,
  usTheatricalDate: titleCountry.theatricalDate,
  homeReleaseDate: titleCountry.homeReleaseDate,
  homeDateFallback: titleCountry.homeDateFallback,
  firstSeenAvailable: titleCountry.firstSeenAvailable,
  inTheatersSince: titleCountry.inTheatersSince,
  isAvailable: titleCountry.isAvailable,
  upcomingTheatricalDate: titleCountry.upcomingTheatricalDate,
  upcomingHomeDate: titleCountry.upcomingHomeDate,
  upcomingHomeService: titleCountry.upcomingHomeService,
  upcomingHomeFallback: titleCountry.upcomingHomeFallback,
  rtCritic: ratings.rtCritic,
  rtCriticCount: ratings.rtCriticCount,
  rtAudience: ratings.rtAudience,
  rtAudienceCount: ratings.rtAudienceCount,
  imdbRating: ratings.imdbRating,
  imdbVotes: ratings.imdbVotes,
};
type ItemRow = {
  [K in keyof typeof ITEM_COLUMNS]: (typeof ITEM_COLUMNS)[K]["_"]["data"] | null;
} & { tmdbId: number; title: string };

/**
 * Which of these movies have a theatrical date in the reference country while the viewer's own country has none (the ids passed are the
 * ones without a theatrical date there). Theatrical dates are never borrowed, so without this a US theatrical film reads "Straight to
 * streaming" in a country whose theatrical date TMDB lacks. The reference country needs no look.
 */
export async function theatricalInReference(db: AnyDb, ids: number[], country: CountryCode): Promise<Set<number>> {
  if (!ids.length || country === REFERENCE_COUNTRY) return new Set();
  const rows = await db
    .select({ id: titleCountry.tmdbId })
    .from(titleCountry)
    .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.country, REFERENCE_COUNTRY), inArray(titleCountry.tmdbId, ids), isNotNull(titleCountry.theatricalDate)));
  return new Set(rows.map((r) => r.id));
}

/** Turn DB rows into card data (genres, where to watch, scores with their faded flag). */
export async function toItems(db: AnyDb, rows: ItemRow[], t: Thresholds, country: CountryCode, soon?: Scope): Promise<MovieItem[]> {
  if (!rows.length) return [];
  const { genresBy, whereFor } = await loadGenresAndWhere(db, rows.map((r) => r.tmdbId), country);
  const refTheatrical = await theatricalInReference(db, rows.filter((r) => !r.usTheatricalDate).map((r) => r.tmdbId), country);
  const today = todayIn(country);
  // Coming soon on At Home: the service TMDB names for the date.
  const svcKeys = soon === "home" ? [...new Set(rows.flatMap((r) => (r.upcomingHomeService ? [r.upcomingHomeService] : [])))] : [];
  const svcBy = new Map(
    svcKeys.length ? (await db.select({ key: services.key, name: services.name, logoPath: services.logoPath }).from(services).where(inArray(services.key, svcKeys))).map((x) => [x.key, x]) : [],
  );
  return rows.map((r) => ({
    tmdbId: r.tmdbId,
    title: r.title,
    posterPath: r.posterPath,
    backdropPath: r.backdropPath,
    posterColor: safeColor(r.posterColor),
    posterAccent: safePalette(r.posterPalette)?.accent ?? null,
    trailerKey: isYoutubeKey(r.trailerKey) ? r.trailerKey : null,
    overview: r.overview,
    runtime: r.runtime,
    usTheatricalDate: r.usTheatricalDate,
    homeReleaseDate: r.homeReleaseDate,
    homeArrival: arrivalDay(r.homeReleaseDate, r.firstSeenAvailable),
    theatersArrival: arrivalDay(r.usTheatricalDate, r.inTheatersSince),
    homeLabel: homeChipLabel(r.homeReleaseDate, r.usTheatricalDate, today),
    homeFallback: !!r.homeDateFallback,
    theatricalElsewhere: !r.usTheatricalDate && refTheatrical.has(r.tmdbId),
    theatersLabel: theatricalChip(r.usTheatricalDate, today).label,
    atHome: !!r.isAvailable,
    genres: genresBy.get(r.tmdbId) ?? [],
    tomatometer: scoreView(r.rtCritic, r.rtCriticCount, t.minCritics, t.hideRatings),
    popcornmeter: scoreView(r.rtAudience, r.rtAudienceCount, t.minAudience, t.hideRatings),
    imdb: scoreView(r.imdbRating, r.imdbVotes, t.minVotes, t.hideRatings),
    where: whereFor(r.tmdbId),
    soon: soon ? soonInfo(soon, r, today, svcBy) : undefined,
  }));
}

function soonInfo(
  kind: Scope,
  r: { upcomingTheatricalDate: string | null; upcomingHomeDate: string | null; upcomingHomeService: string | null; upcomingHomeFallback?: boolean | null },
  today: string,
  svcBy: Map<string, { key: string; name: string; logoPath: string | null }>,
): SoonInfo | null {
  const date = kind === "theaters" ? r.upcomingTheatricalDate : r.upcomingHomeDate;
  if (!date) return null;
  const out = date <= today;
  return { kind, date, chip: soonChip(date, today, kind), out, outText: out ? outLabel(date, today, kind) : null, service: kind === "home" && r.upcomingHomeService ? (svcBy.get(r.upcomingHomeService) ?? null) : null, fallback: kind === "home" && !!r.upcomingHomeFallback };
}

type QueryOpts = {
  /** Whose availability and dates: the viewer's country (required, so no call can forget it). */
  country: CountryCode;
  offset?: number;
  limit?: number;
  /** Which page: "home" (default) or "theaters". */
  scope?: Scope;
  /** The signed-in user: their "Not interested" movies are left out. */
  userId?: string | null;
  /** Only these movies (home sections: trending, similar, friends' picks run through the page's filters). */
  ids?: number[];
};

/** The conditions, order and paging both the card query and the ids-only query run on. */
function moviePlan(db: AnyDb, f: MovieFilters, opts: QueryOpts) {
  const limit = Math.min(Math.max(opts.limit ?? PAGE_SIZE, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);

  const critic = effective(ratings.rtCritic, ratings.rtCriticCount, f.minCritics);
  const audience = effective(ratings.rtAudience, ratings.rtAudienceCount, f.minAudience);
  const imdb = effective(ratings.imdbRating, ratings.imdbVotes, f.minVotes);

  const scope = opts.scope ?? "home";
  const soon = f.when === "soon";
  const dateCol = scope === "theaters" ? titleCountry.theatricalDate : titleCountry.homeReleaseDate;
  const conds = filterConds(db, f, { scope, userId: opts.userId, country: opts.country });
  if (opts.ids) conds.push(opts.ids.length ? inArray(movies.tmdbId, opts.ids.slice(0, 500)) : sql`false`);

  const byNewest = sql`${dateCol} desc nulls last`;
  // "Most reviewed": how many people rated it (IMDb votes, else Rotten Tomatoes audience count). Not a score, so a spoiler-free user keeps it.
  const reviewCount = sql`coalesce(${ratings.imdbVotes}, ${ratings.rtAudienceCount})`;
  const tie = desc(movies.tmdbId);
  const orderBy: SQL[] = (() => {
    // Coming soon: soonest first (then the most anticipated of a day), the most anticipated first, or by score (ties: soonest).
    if (soon) {
      const bySoonest = [asc(soonDateColumnCountry(scope)), sql`${movies.tmdbPopularity} desc nulls last`, tie];
      switch (f.sort) {
        case "popular":
          return [sql`${movies.tmdbPopularity} desc nulls last`, tie];
        case "tomatometer":
          return [sql`${critic} desc nulls last`, ...bySoonest];
        case "popcornmeter":
          return [sql`${audience} desc nulls last`, ...bySoonest];
        case "imdb":
          return [sql`${imdb} desc nulls last`, ...bySoonest];
        case "title":
          return [asc(movies.sortTitle), asc(movies.tmdbId)];
        default:
          return bySoonest;
      }
    }
    switch (f.sort) {
      case "popular":
        return [sql`${movies.tmdbPopularity} desc nulls last`, tie];
      case "theatrical":
        return [sql`${titleCountry.theatricalDate} desc nulls last`, byNewest, tie];
      case "tomatometer":
        return [sql`${critic} desc nulls last`, byNewest, tie];
      case "popcornmeter":
        return [sql`${audience} desc nulls last`, byNewest, tie];
      case "imdb":
        return [sql`${imdb} desc nulls last`, byNewest, tie];
      case "reviews":
        return [sql`${reviewCount} desc nulls last`, byNewest, tie];
      case "title":
        return [asc(movies.sortTitle), asc(movies.tmdbId)];
      default:
        return [byNewest, tie];
    }
  })();

  return { conds, orderBy, limit, offset, scope, soon };
}

export async function queryMovies(db: AnyDb, f: MovieFilters, opts: QueryOpts): Promise<MoviePage> {
  const { conds, orderBy, limit, offset, scope, soon } = moviePlan(db, f, opts);
  const rows = await db
    .select(ITEM_COLUMNS)
    .from(movies)
    .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, opts.country))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(and(...conds))
    .orderBy(...orderBy)
    .limit(limit + 1)
    .offset(offset);

  const hasMore = rows.length > limit;
  return { items: await toItems(db, rows.slice(0, limit), f, opts.country, soon ? scope : undefined), hasMore };
}

/**
 * How many listed movies match the filters (sorting is irrelevant). `since` ("YYYY-MM-DD"): only the ones that arrived after that day
 * (`arrivalSql`: the later of the release date and the day our sync first saw it there): the "N new" of a smart list. Not for Coming soon.
 */
export async function countMovies(db: AnyDb, f: MovieFilters, country: CountryCode, scope: Scope = "home", userId?: string | null, since?: string | null): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(movies)
    .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(and(...filterConds(db, f, { scope, userId, country }), since ? sql`${arrivalSql(scope)} > ${since}` : undefined));
  return r?.n ?? 0;
}

/** Listed movies by id, in the order given (ids that aren't listed are skipped, unless `includeUnlisted`: the watchlist). */
export async function getMoviesByIds(db: AnyDb, ids: number[], t: Thresholds, opts: { country: CountryCode; includeUnlisted?: boolean }): Promise<MovieItem[]> {
  if (!ids.length) return [];
  const rows = await db
    .select(ITEM_COLUMNS)
    .from(movies)
    .leftJoin(titleCountry, tcOn("movie", movies.tmdbId, opts.country))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(and(opts.includeUnlisted ? undefined : eq(titleCountry.isListed, true), inArray(movies.tmdbId, ids)));
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => order.get(a.tmdbId)! - order.get(b.tmdbId)!);
  return toItems(db, rows, t, opts.country);
}

/**
 * "More like this": movies we list (so you can watch them now). TMDB's recommendations / similar first,
 * then listed movies with the most genres in common. See pickSimilar.
 */
export async function getSimilarMovies(
  db: AnyDb,
  movie: { tmdbId: number; originalLanguage: string | null; genreIds: number[] },
  related: { recommended: number[]; similar: number[] },
  t: Thresholds,
  country: CountryCode,
  limit = 6,
  userId?: string | null,
): Promise<MovieItem[]> {
  return getMoviesByIds(db, await similarMovieIds(db, movie, related, t, country, limit, userId), t, { country });
}

/** The ids behind getSimilarMovies, best first, without loading the movies (one query; for callers that filter the ids further). */
export async function similarMovieIds(
  db: AnyDb,
  movie: { tmdbId: number; originalLanguage: string | null; genreIds: number[] },
  related: { recommended: number[]; similar: number[] },
  t: Thresholds,
  country: CountryCode,
  limit = 6,
  userId?: string | null,
): Promise<number[]> {
  const wanted = [...new Set([...related.recommended, ...related.similar])];
  const sharesGenre = movie.genreIds.length
    ? sql`${movies.tmdbId} in (select movie_id from movie_genres where genre_id in (${sql.join(movie.genreIds.map((g) => sql`${g}`), sql`, `)}))`
    : undefined;
  const wantedCond = wanted.length ? inArray(movies.tmdbId, wanted) : undefined;
  const pool = or(sharesGenre, wantedCond);
  if (!pool) return [];

  const rows = await db
    .select({
      id: movies.tmdbId,
      language: movies.originalLanguage,
      rtCritic: ratings.rtCritic,
      rtCriticCount: ratings.rtCriticCount,
      genreIds: sql<number[]>`coalesce(array(select genre_id from movie_genres where movie_id = ${movies.tmdbId}), '{}')`,
    })
    .from(movies)
    .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    // "home" on purpose, whatever page asks: these ids are scope-agnostic (cached per seed for the "Because you liked" row, and the page of
    // "More like this" is At home), so the In theaters exemption is NOT applied here. The In theaters row then intersects these ids with that
    // page's own list (`queryMovies` with `ids`, which does apply the exemption): a film too new to have reviews is simply not suggested.
    .where(and(eq(titleCountry.isListed, true), reviewedCond(t, "home", country), sql`${movies.tmdbId} <> ${movie.tmdbId}`, pool, userId ? notInterestedCond(userId, "movie", movies.tmdbId) : undefined));

  return pickSimilar({
    id: movie.tmdbId,
    genreIds: movie.genreIds,
    language: movie.originalLanguage,
    recommendedIds: related.recommended,
    similarIds: related.similar,
    candidates: rows.map((r) => ({
      id: r.id,
      language: r.language,
      genreIds: r.genreIds,
      // Spoiler-free: the ranking doesn't lean on a score either.
      score: !t.hideRatings && (r.rtCriticCount ?? 0) >= t.minCritics ? r.rtCritic : null,
    })),
    limit,
  });
}

/** Genres and where-to-watch (grouped stream/free/rent/buy, services in display order) for some movies. */
export async function loadGenresAndWhere(db: AnyDb, ids: number[], country: CountryCode) {
  const [genreRows, offerRows, linkRows] = await Promise.all([
    db
      .select({ movieId: movieGenres.movieId, name: genres.name })
      .from(movieGenres)
      .innerJoin(genres, eq(genres.id, movieGenres.genreId))
      .where(inArray(movieGenres.movieId, ids))
      .orderBy(asc(genres.name)),
    db
      .select({
        movieId: availability.movieId,
        type: availability.type,
        providerId: providers.id,
        providerName: providers.name,
        providerLogo: providers.logoPath,
        serviceKey: services.key,
        serviceName: services.name,
        serviceLogo: services.logoPath,
        sortOrder: services.sortOrder,
      })
      .from(availability)
      .innerJoin(providers, eq(providers.id, availability.providerId))
      .leftJoin(services, eq(services.key, providers.serviceKey))
      .where(and(inArray(availability.movieId, ids), eq(availability.country, country))),
    db
      .select({ movieId: watchLinks.movieId, serviceKey: watchLinks.serviceKey, type: watchLinks.type, link: watchLinks.link })
      .from(watchLinks)
      .where(and(inArray(watchLinks.movieId, ids), eq(watchLinks.country, country))),
  ]);

  const linksBy = new Map<string, { type: string; link: string }[]>(); // `${movieId}|${serviceKey}`
  for (const l of linkRows) {
    const k = `${l.movieId}|${l.serviceKey}`;
    (linksBy.get(k) ?? linksBy.set(k, []).get(k)!).push({ type: l.type, link: l.link });
  }

  const genresBy = new Map<number, string[]>();
  for (const g of genreRows) (genresBy.get(g.movieId) ?? genresBy.set(g.movieId, []).get(g.movieId)!).push(g.name);

  const groupOf = (t: string): WhereGroup["type"] =>
    t === "flatrate" ? "stream" : t === "free" || t === "ads" ? "free" : (t as "rent" | "buy");
  const order: WhereGroup["type"][] = ["stream", "free", "rent", "buy"];

  const offersBy = new Map<number, Map<WhereGroup["type"], Map<string, Omit<WhereGroup["services"][number], "url" | "direct"> & { o: number }>>>();
  for (const o of offerRows) {
    const m = offersBy.get(o.movieId) ?? offersBy.set(o.movieId, new Map()).get(o.movieId)!;
    const g = m.get(groupOf(o.type)) ?? m.set(groupOf(o.type), new Map()).get(groupOf(o.type))!;
    const key = o.serviceKey ?? `p${o.providerId}`;
    if (!g.has(key))
      g.set(key, {
        key,
        name: o.serviceName ?? o.providerName,
        logoPath: o.serviceLogo ?? o.providerLogo,
        o: o.sortOrder ?? 1000,
      });
  }

  const whereFor = (id: number): WhereGroup[] =>
    order.flatMap((type) => {
      const g = offersBy.get(id)?.get(type);
      if (!g) return [];
      const list = [...g.values()].sort((a, b) => a.o - b.o || a.name.localeCompare(b.name));
      return [
        {
          type,
          services: list.map(({ key, name, logoPath }) => ({
            key,
            name,
            logoPath,
            ...pickWatchUrl(linksBy.get(`${id}|${key}`), type === "stream" ? "flatrate" : type, id, country),
          })),
        },
      ];
    });
  return { genresBy, whereFor };
}

export type FilterOptions = {
  /**
   * Services with at least one listed movie: featured first, then their display order.
   * `matchCount` = how many of its listed movies pass the *other* filters (everything but services).
   */
  services: { key: string; name: string; logoPath: string | null; isFeatured: boolean; /** Brand color for the selected tile (hand-picked, else from the logo). */ brandColor: string | null; matchCount: number }[];
  genres: { id: number; name: string; movieCount: number }[];
  /** Original languages of listed movies, most common first. */
  languages: { code: string; count: number }[];
};

/** The featured services plus those with listed movies in the country or already picked (featured first), and genres, for the filter controls. */
export async function getFilterOptions(db: AnyDb, country: CountryCode, f?: MovieFilters, scope: Scope = "home", userId?: string | null, keep: string[] = []): Promise<FilterOptions> {
  // Services the person already picked stay listed (by their real name and logo) even where nothing is offered: a saved Hulu in Canada is "Hulu, No movies", not "hulu".
  const keepKeys = [...new Set([...(f?.services ?? []), ...keep])];
  const movieCount = sql<number>`count(distinct ${movies.tmdbId})::int`;
  const langCount = sql<number>`count(*)::int`;
  const theaters = scope === "theaters";
  const soon = f?.when === "soon";
  /** The movies this page lists. */
  const released = f && !soon && !theaters ? releasedCond(f) : undefined;
  // Not interested and the review-count rule (hidden titles) leave the counts too, so every number agrees with the list.
  const reviewed = f && !soon ? reviewedCond(f, scope, country) : undefined;
  const baseScope = soon ? soonCondCountry(scope, todayIn(country)) : and(theaters ? eq(titleCountry.inTheaters, true) : eq(titleCountry.isListed, true), released, reviewed)!;
  const inScope = userId ? and(baseScope, notInterestedCond(userId, "movie", movies.tmdbId))! : baseScope;
  const otherConds = f ? filterConds(db, f, { skipServices: true, scope, userId, country }) : [inScope];
  const dbTypes = f ? dbTypesOf(f) : new Set<string>();
  const none = <T,>() => Promise.resolve([] as T[]);
  // Distinct (service, movie) pairs first, then counted: a hash aggregate instead of a sort for count(distinct) on ~200k offers.
  const matchPairs = db
    .selectDistinct({ key: providers.serviceKey, id: movies.tmdbId })
    .from(providers)
    .innerJoin(availability, and(eq(availability.providerId, providers.id), eq(availability.country, country), dbTypes.size ? inArray(availability.type, [...dbTypes] as never[]) : undefined))
    .innerJoin(movies, eq(movies.tmdbId, availability.movieId))
    .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(and(...otherConds))
    .as("match_pairs");
  const [svc, matches, gen, langs] = await Promise.all([
    // No services on the Theaters page.
    // (An EXISTS, not a count per service: with ~15k listed movies counting every offer on every page view is the slowest query there is.)
    theaters ? none<{ key: string; name: string; logoPath: string | null; isFeatured: boolean; brandColor: string | null }>() : db
      .select({
        key: services.key,
        name: services.name,
        logoPath: services.logoPath,
        isFeatured: services.isFeatured,
        brandColor: services.brandColor,
      })
      .from(services)
      // The featured services are in everyone's list (even where they have nothing: "No movies"); the rest only where they have listed movies.
      .where(
        or(
          eq(services.isFeatured, true),
          keepKeys.length ? inArray(services.key, keepKeys) : undefined,
          exists(
            db
              .select({ one: sql`1` })
              .from(providers)
              .innerJoin(availability, and(eq(availability.providerId, providers.id), eq(availability.country, country)))
              .innerJoin(titleCountry, and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, availability.movieId), eq(titleCountry.country, country), eq(titleCountry.isListed, true)))
              .where(eq(providers.serviceKey, services.key)),
          ),
        ),
      )
      .orderBy(desc(services.isFeatured), asc(services.sortOrder), asc(services.name)),
    // Per service: movies that pass every other filter (and are offered the chosen way, if "how you watch" is set).
    // Coming soon: movies whose announced date is a premiere on that service.
    theaters ? none<{ key: string | null; n: number }>() : soon ? db
      .select({ key: titleCountry.upcomingHomeService, n: sql<number>`count(*)::int` })
      .from(movies)
      .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
      .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
      .where(and(...otherConds))
      .groupBy(titleCountry.upcomingHomeService) : db
      .select({ key: matchPairs.key, n: sql<number>`count(*)::int` })
      .from(matchPairs)
      .groupBy(matchPairs.key),
    db
      .select({ id: genres.id, name: genres.name, movieCount })
      .from(genres)
      .innerJoin(movieGenres, eq(movieGenres.genreId, genres.id))
      .innerJoin(movies, eq(movies.tmdbId, movieGenres.movieId))
      .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
      .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
      .where(inScope)
      .groupBy(genres.id, genres.name)
      .orderBy(asc(genres.name)),
    db
      .select({ code: movies.originalLanguage, count: langCount })
      .from(movies)
      .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
      .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
      .where(and(inScope, sql`${movies.originalLanguage} is not null`))
      .groupBy(movies.originalLanguage)
      .orderBy(desc(langCount)),
  ]);
  const matchBy = new Map(matches.map((m) => [m.key, m.n]));
  return {
    services: svc.map((x) => ({ ...x, brandColor: safeColor(brandColorFor(x.key, x.brandColor)), matchCount: matchBy.get(x.key) ?? 0 })),
    genres: gen,
    languages: langs.flatMap((l) => (l.code ? [{ code: l.code, count: l.count }] : [])),
  };
}

export type MovieDetail = {
  tmdbId: number;
  imdbId: string | null;
  title: string;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  posterColor: string | null;
  /** Dominant / accent / shadow colors of the poster (null until computed). */
  posterPalette: PosterPalette | null;
  originalLanguage: string | null;
  runtime: number | null;
  usTheatricalDate: string | null;
  homeReleaseDate: string | null;
  isListed: boolean;
  /** The rating board's certification in this country ("R", "14A"), as stored by the sync. */
  certification: string | null;
  adult: boolean;
  /** TMDB collection (series) id, when we've read it. */
  collectionId: number | null;
  usDigitalDate: string | null;
  usPhysicalDate: string | null;
  mdblistDigitalDate: string | null;
  /** Flagged by the daily theaters step as playing in US theaters now. */
  inTheaters: boolean;
  /** The announced US home date stored by the Coming soon sync (real dates only), with the service's name for a streaming premiere. */
  upcomingHome: { date: string; serviceName: string | null; fallback: boolean } | null;
  /** `homeReleaseDate` is the reference country's date (this country has none): shown with a marker. Never true for the US. */
  homeDateFallback: boolean;
  /** This country has no theatrical date of its own but the reference country does (see `MovieItem.theatricalElsewhere`). */
  theatricalElsewhere?: boolean;
  /** When we last fetched its TMDB details (null: never). */
  detailsFetchedAt: Date | null;
  isAvailable: boolean;
  genres: string[];
  genreIds: number[];
  where: WhereGroup[];
  tomatometer: ScoreView;
  popcornmeter: ScoreView;
  imdb: ScoreView;
  metacritic: { value: number | null; count: number | null };
  letterboxd: { value: number | null; count: number | null };
  rtUrl: string | null;
  ratingsFetchedAt: Date | null;
  ratingsNextRefreshAt: Date | null;
};

/** One movie with everything we store about it (null if unknown). */
export async function getMovieDetail(
  db: AnyDb,
  id: number,
  t: Thresholds,
  country: CountryCode,
): Promise<MovieDetail | null> {
  const [r] = await db
    .select({ m: movies, r: ratings, c: titleCountry })
    .from(movies)
    .leftJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(eq(movies.tmdbId, id));
  if (!r) return null;
  const { m } = r;
  const c = r.c;
  const rt = r.r;
  const { genresBy, whereFor } = await loadGenresAndWhere(db, [id], country);
  const [svc] = c?.upcomingHomeService ? await db.select({ name: services.name }).from(services).where(eq(services.key, c.upcomingHomeService)) : [];
  const upcomingServiceName = svc?.name ?? null;
  const genreIds = (await db.select({ id: movieGenres.genreId }).from(movieGenres).where(eq(movieGenres.movieId, id))).map((g) => g.id);
  return {
    tmdbId: m.tmdbId,
    imdbId: m.imdbId,
    title: m.title,
    overview: m.overview,
    posterPath: m.posterPath,
    backdropPath: m.backdropPath,
    posterColor: safeColor(m.posterColor),
    posterPalette: safePalette(m.posterPalette),
    originalLanguage: m.originalLanguage,
    runtime: m.runtime,
    usTheatricalDate: c?.theatricalDate ?? null,
    homeReleaseDate: c?.homeReleaseDate ?? null,
    homeDateFallback: !!c?.homeDateFallback,
    theatricalElsewhere: !c?.theatricalDate && (await theatricalInReference(db, [id], country)).has(id),
    isListed: c?.isListed ?? false,
    certification: c?.certification ?? null,
    adult: m.adult,
    collectionId: m.collectionId,
    usDigitalDate: c?.digitalDate ?? null,
    usPhysicalDate: c?.physicalDate ?? null,
    mdblistDigitalDate: m.mdblistDigitalDate,
    inTheaters: c?.inTheaters ?? false,
    upcomingHome: c?.upcomingHomeDate ? { date: c.upcomingHomeDate, serviceName: upcomingServiceName, fallback: !!c.upcomingHomeFallback } : null,
    detailsFetchedAt: m.detailsFetchedAt,
    isAvailable: c?.isAvailable ?? false,
    genres: genresBy.get(id) ?? [],
    genreIds,
    where: whereFor(id),
    tomatometer: scoreView(rt?.rtCritic ?? null, rt?.rtCriticCount ?? null, t.minCritics, t.hideRatings),
    popcornmeter: scoreView(rt?.rtAudience ?? null, rt?.rtAudienceCount ?? null, t.minAudience, t.hideRatings),
    imdb: scoreView(rt?.imdbRating ?? null, rt?.imdbVotes ?? null, t.minVotes, t.hideRatings),
    metacritic: t.hideRatings ? { value: null, count: null } : { value: rt?.metacritic ?? null, count: rt?.metacriticCount ?? null },
    letterboxd: t.hideRatings ? { value: null, count: null } : { value: rt?.letterboxd ?? null, count: rt?.letterboxdVotes ?? null },
    // The RT page (a score link) is a spoiler link too.
    rtUrl: t.hideRatings ? null : (rt?.rtUrl ?? null),
    ratingsFetchedAt: rt?.fetchedAt ?? null,
    ratingsNextRefreshAt: rt?.nextRefreshAt ?? null,
  };
}
