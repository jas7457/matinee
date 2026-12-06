import "server-only";
import { and, asc, type AnyColumn, desc, eq, exists, gte, inArray, or, sql, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@/db/schema";
import { addDays } from "./format";
import { todayIn, type CountryCode } from "./countries";
import { tcOn } from "./title-country-sql";
import type { Thresholds, ScoreView, WhereGroup } from "./movies-query";
import { safeColor, safePalette, type PosterPalette } from "./poster-color";
import { brandColorFor, isLiveTvService } from "./services";
import { ENDED_STATUSES, RETURNING_STATUSES, type ShowFilters } from "./show-filters";
import { seasonsLabel, showChip, showRunLine, showSoon, showYears, tmdbShowWatchUrl, type ShowSoon } from "./show-format";
import { notInterestedCond } from "./not-interested";
import { HIDDEN_SCORE } from "./hide-ratings";
import { pickSimilar } from "./similar";
import { hasTrustedScoreCond, RECENT_SEASON_DAYS } from "./reviewed-sql";
import { arrivalDay } from "./smart-list";
import { isYoutubeKey } from "./trailer";
import { SYNC_CONFIG as CFG } from "@/sync/config";
import { ensureShowBudgeted } from "@/sync/tv-ondemand";

const { shows, showRatings, showAvailability, showGenres, tvGenres, providers, services, titleCountry } = schema;

type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;

export const SHOW_PAGE_SIZE = 24;
export type ShowScope = "now" | "soon";

/** One show on a poster card (the TV twin of `MovieItem`). Scores are the same `ScoreView`s the movie cards use, so `PosterScores` renders them. */
export type ShowItem = {
  tmdbId: number;
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
  /** Dominant poster color ("#rrggbb"): tints hovers and glows. */
  posterColor: string | null;
  /** The poster's vivid accent (from its palette): the browse pages' background glow (PosterGlow) reads it. */
  posterAccent?: string | null;
  /** YouTube id of its trailer (null: none known). */
  trailerKey: string | null;
  overview: string | null;
  /** TMDB status: Returning Series / Ended / Canceled / In Production / Planned / Pilot. */
  status: string | null;
  /** Seasons that have aired (specials excluded); null until the first one does. */
  seasons: number | null;
  episodes: number | null;
  /** Typical episode length in minutes. */
  episodeRunTime: number | null;
  contentRating: string | null;
  /** "2022–present", "2019–2024", "2019". */
  years: string | null;
  firstAirDate: string | null;
  /** When the latest season premiered (what "Newest" sorts by; a smart list flags it "New" when it is after the last look). */
  latestAirDate?: string | null;
  /** The day it arrived, for a smart list's "New": the later of the latest season's premiere and the day our sync first saw it available (`SHOW_ARRIVAL`). */
  arrival?: string | null;
  /** Poster chip on Now, computed on the server: "S5 · Jun 25", "New ep Dec 2", "S5 · 2019", "Ended". */
  chip: string;
  /** The latest season premiered in the last 7 days ("New this week"). */
  recent: boolean;
  /** The line under the title: "5 seasons · Drama". */
  sub: string;
  genres: string[];
  tomatometer: ScoreView;
  popcornmeter: ScoreView;
  imdb: ScoreView;
  /** Where to watch, grouped stream / free / rent / buy; every logo links to TMDB's watch page (`direct: false`). */
  where: WhereGroup[];
  /** Coming soon only: the announced season (poster chip "S6 · Dec 8", week group, ...). Null on Now. */
  soon: ShowSoon | null;
};

export type ShowPage = { items: ShowItem[]; hasMore: boolean; page: number };

/** Score only counts when its review count reaches the threshold. */
function effective(score: AnyColumn, count: AnyColumn, min: number) {
  return sql<number | null>`case when coalesce(${count}, 0) >= ${min} then ${score} end`;
}
/**
 * TV Now hides a show none of whose scores has enough reviews (`hasTrustedScoreCond`: the "any score" rule with the viewer's three minimums;
 * same as the movie pages). Not for Coming soon (nothing has reviews yet).
 */
export function showReviewedCond(t: Pick<ShowFilters, "minCritics" | "minAudience" | "minVotes">, today?: string): SQL | undefined {
  const trusted = hasTrustedScoreCond({ critic: showRatings.rtCritic, criticCount: showRatings.rtCriticCount, audience: showRatings.rtAudience, audienceCount: showRatings.rtAudienceCount, imdb: showRatings.imdbRating, imdbVotes: showRatings.imdbVotes }, t);
  if (!trusted || !today) return trusted;
  // A season that premiered in the last 14 days is exempt (its reviews are still coming in), like new films on In theaters.
  return or(trusted, gte(shows.latestSeasonAirDate, addDays(today, -RECENT_SEASON_DAYS)));
}
function scoreView(value: number | null | undefined, count: number | null | undefined, min: number, hide = false): ScoreView {
  // Spoiler-free: the number never leaves the query layer.
  if (hide) return HIDDEN_SCORE;
  if (value === null || value === undefined) return { value: null, count: count ?? null, faded: false };
  return { value, count: count ?? null, faded: (count ?? 0) < min };
}

function dbTypesOf(f: Pick<ShowFilters, "types">) {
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

/** Soon: an announced season / premiere ahead (within a year), or one whose day has come but the show isn't on a service yet (release-day grace). */
export function showSoonCond(today: string): SQL {
  const col = shows.nextSeasonAirDate;
  const from = addDays(today, -CFG.tv.arrivalGraceDays);
  const to = addDays(today, CFG.tv.soonWindowDays);
  return and(
    eq(titleCountry.isListed, true),
    or(and(sql`${col} > ${today}`, sql`${col} <= ${to}`), and(sql`${col} >= ${from}`, sql`${col} <= ${today}`, eq(titleCountry.isAvailable, false)))!,
  )!;
}

/** Now: listed and on a service in the country (the caller joins that country's `title_country` row). */
export const showNowCond = (): SQL => and(eq(titleCountry.isListed, true), eq(titleCountry.isAvailable, true))!;

/** "Status": returning (still going) and/or ended. Both or none = any. */
export function statusCond(f: Pick<ShowFilters, "status">): SQL | undefined {
  const s = new Set(f.status);
  if (s.size === 0 || s.size === 2) return undefined;
  return inArray(shows.status, s.has("returning") ? [...RETURNING_STATUSES] : [...ENDED_STATUSES]);
}

/** "Length": typical episode runtime at most `maxLen` minutes (an unknown runtime doesn't pass; no condition when no length is set). */
export function showLengthCond(f: Pick<ShowFilters, "maxLen">): SQL | undefined {
  return f.maxLen === null ? undefined : sql`${shows.episodeRunTime} <= ${f.maxLen}`;
}

/** "Released": the year range of the show's FIRST air date, inclusive. Now only. */
export function showReleasedCond(f: Pick<ShowFilters, "releasedFrom" | "releasedTo">): SQL | undefined {
  const parts: SQL[] = [];
  if (f.releasedFrom !== null) parts.push(sql`${shows.firstAirDate} >= ${`${f.releasedFrom}-01-01`}`);
  if (f.releasedTo !== null) parts.push(sql`${shows.firstAirDate} <= ${`${f.releasedTo}-12-31`}`);
  return parts.length ? and(...parts) : undefined;
}

/** A show whose network is one of these services (jsonb containment on `shows.networks[].service`). */
function onNetwork(serviceKeys: string[]): SQL {
  return or(...serviceKeys.map((k) => sql`${shows.networks} @> ${JSON.stringify([{ service: k }])}::jsonb`))!;
}

/**
 * WHERE conditions for a filter set. `skipServices`: ignore the services filter (for per-service counts). `userId`: the signed-in user, whose
 * "Not interested" shows are left out (one anti-join, see notInterestedCond); signed out adds nothing.
 */
function filterConds(db: AnyDb, f: ShowFilters, scope: ShowScope, opts: { skipServices?: boolean; userId?: string | null; country: CountryCode }): (SQL | undefined)[] {
  const conds = baseFilterConds(db, f, scope, opts);
  if (opts.userId) conds.push(notInterestedCond(opts.userId, "tv", shows.tmdbId));
  return conds;
}

function baseFilterConds(db: AnyDb, f: ShowFilters, scope: ShowScope, opts: { skipServices?: boolean; country: CountryCode }): (SQL | undefined)[] {
  const soon = scope === "soon";
  const conds: (SQL | undefined)[] = [soon ? showSoonCond(todayIn(opts.country)) : showNowCond(), soon ? undefined : showReleasedCond(f)];
  const dbTypes = dbTypesOf(f);
  const svcs = opts.skipServices ? [] : f.services;
  if (!soon && (svcs.length || dbTypes.size)) {
    // Services and "how you watch" must match the same offer.
    conds.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(showAvailability)
          .innerJoin(providers, eq(providers.id, showAvailability.providerId))
          .where(
            and(
              eq(showAvailability.showId, shows.tmdbId),
              eq(showAvailability.country, opts.country),
              svcs.length ? inArray(providers.serviceKey, svcs) : undefined,
              dbTypes.size ? inArray(showAvailability.type, [...dbTypes] as never[]) : undefined,
            ),
          ),
      ),
    );
  }
  if (soon && svcs.length) {
    // Coming soon: a show that is already on the service (a new season of it), or that airs on that network (a Netflix original). "How you watch" doesn't apply.
    conds.push(
      or(
        exists(
          db
            .select({ one: sql`1` })
            .from(showAvailability)
            .innerJoin(providers, eq(providers.id, showAvailability.providerId))
            .where(and(eq(showAvailability.showId, shows.tmdbId), eq(showAvailability.country, opts.country), inArray(providers.serviceKey, svcs))),
        ),
        onNetwork(svcs),
      ),
    );
  }
  if (f.genres.length) {
    conds.push(exists(db.select({ one: sql`1` }).from(showGenres).where(and(eq(showGenres.showId, shows.tmdbId), inArray(showGenres.genreId, f.genres)))));
  }
  if (f.languages.length) conds.push(inArray(shows.originalLanguage, f.languages));
  conds.push(showLengthCond(f), statusCond(f), soon ? undefined : showReviewedCond(f, todayIn(opts.country)));
  if (f.minRt !== null) conds.push(gte(effective(showRatings.rtCritic, showRatings.rtCriticCount, f.minCritics), f.minRt));
  if (f.minPop !== null) conds.push(gte(effective(showRatings.rtAudience, showRatings.rtAudienceCount, f.minAudience), f.minPop));
  if (f.minImdb !== null) conds.push(gte(effective(showRatings.imdbRating, showRatings.imdbVotes, f.minVotes), f.minImdb));
  return conds;
}

/** The day a show arrived: `greatest(latest season premiere, first seen available)`; the same rule as `arrivalDay` on the cards. */
export const SHOW_ARRIVAL = sql`greatest(${shows.latestSeasonAirDate}, ${titleCountry.firstSeenAvailable})`;

export const SHOW_ITEM_COLUMNS = {
  tmdbId: shows.tmdbId,
  name: shows.name,
  posterPath: shows.posterPath,
  backdropPath: shows.backdropPath,
  posterColor: shows.posterColor,
  posterPalette: shows.posterPalette,
  trailerKey: shows.trailerKey,
  overview: shows.overview,
  status: shows.status,
  numberOfSeasons: shows.numberOfSeasons,
  numberOfEpisodes: shows.numberOfEpisodes,
  episodeRunTime: shows.episodeRunTime,
  contentRating: titleCountry.certification,
  firstAirDate: shows.firstAirDate,
  lastAirDate: shows.lastAirDate,
  latestSeasonNumber: shows.latestSeasonNumber,
  latestSeasonAirDate: shows.latestSeasonAirDate,
  firstSeenAvailable: titleCountry.firstSeenAvailable,
  nextSeasonNumber: shows.nextSeasonNumber,
  nextSeasonAirDate: shows.nextSeasonAirDate,
  nextEpisodeAirDate: shows.nextEpisodeAirDate,
  rtCritic: showRatings.rtCritic,
  rtCriticCount: showRatings.rtCriticCount,
  rtAudience: showRatings.rtAudience,
  rtAudienceCount: showRatings.rtAudienceCount,
  imdbRating: showRatings.imdbRating,
  imdbVotes: showRatings.imdbVotes,
};
type ItemRow = { [K in keyof typeof SHOW_ITEM_COLUMNS]: (typeof SHOW_ITEM_COLUMNS)[K]["_"]["data"] | null } & { tmdbId: number; name: string };

/** Turn DB rows into card data (genres, where to watch, scores with their faded flag, chips). */
export async function toShowItems(db: AnyDb, rows: ItemRow[], t: Thresholds, country: CountryCode, opts: { soon?: boolean } = {}): Promise<ShowItem[]> {
  if (!rows.length) return [];
  const { genresBy, whereFor } = await loadShowGenresAndWhere(db, rows.map((r) => r.tmdbId), country);
  const today = todayIn(country);
  return rows.map((r) => {
    const dates = {
      latestSeasonNumber: r.latestSeasonNumber, latestSeasonAirDate: r.latestSeasonAirDate, nextSeasonNumber: r.nextSeasonNumber,
      nextSeasonAirDate: r.nextSeasonAirDate, nextEpisodeAirDate: r.nextEpisodeAirDate, status: r.status,
    };
    const genreNames = genresBy.get(r.tmdbId) ?? [];
    const chip = showChip(dates, today);
    const soon = opts.soon ? showSoon(dates, today) : null;
    return {
      tmdbId: r.tmdbId,
      name: r.name,
      posterPath: r.posterPath,
      backdropPath: r.backdropPath,
      posterColor: safeColor(r.posterColor),
      posterAccent: safePalette(r.posterPalette)?.accent ?? null,
      trailerKey: isYoutubeKey(r.trailerKey) ? r.trailerKey : null,
      overview: r.overview,
      status: r.status,
      seasons: r.numberOfSeasons,
      episodes: r.numberOfEpisodes,
      episodeRunTime: r.episodeRunTime,
      contentRating: r.contentRating,
      years: showYears(r, today),
      firstAirDate: r.firstAirDate,
      latestAirDate: r.latestSeasonAirDate,
      arrival: arrivalDay(r.latestSeasonAirDate, r.firstSeenAvailable),
      chip: chip.label,
      recent: chip.recent,
      sub: [seasonsLabel(r.numberOfSeasons), genreNames[0]].filter(Boolean).join(" · "),
      genres: genreNames,
      tomatometer: scoreView(r.rtCritic, r.rtCriticCount, t.minCritics, t.hideRatings),
      popcornmeter: scoreView(r.rtAudience, r.rtAudienceCount, t.minAudience, t.hideRatings),
      imdb: scoreView(r.imdbRating, r.imdbVotes, t.minVotes, t.hideRatings),
      where: whereFor(r.tmdbId),
      soon,
    };
  });
}

/**
 * One page of shows. `scope`: "now" (listed and on a US service) or "soon" (an announced season / series premiere ahead).
 * `page` is 1-based. Option: `limit` (default 24).
 */
type ShowQueryOpts = { /** Whose availability: the viewer's country (required, so no call can forget it). */ country: CountryCode; limit?: number; /** The signed-in user: their "Not interested" shows are left out. */ userId?: string | null; /** Only these shows (home sections: trending, similar, friends' picks run through the page's filters). */ ids?: number[] };

/** The conditions, order and paging both the card query and the ids-only query run on. */
function showPlan(db: AnyDb, f: ShowFilters, scope: ShowScope, page: number, opts: ShowQueryOpts) {
  const limit = Math.min(Math.max(opts.limit ?? SHOW_PAGE_SIZE, 1), 100);
  const pageNo = Math.max(Math.floor(page) || 1, 1);
  const offset = (pageNo - 1) * limit;
  const soon = scope === "soon";

  const critic = effective(showRatings.rtCritic, showRatings.rtCriticCount, f.minCritics);
  const audience = effective(showRatings.rtAudience, showRatings.rtAudienceCount, f.minAudience);
  const imdb = effective(showRatings.imdbRating, showRatings.imdbVotes, f.minVotes);

  const conds = filterConds(db, f, scope, { userId: opts.userId, country: opts.country });
  if (opts.ids) conds.push(opts.ids.length ? inArray(shows.tmdbId, opts.ids.slice(0, 500)) : sql`false`);

  const tie = desc(shows.tmdbId);
  const byNewest = sql`${shows.latestSeasonAirDate} desc nulls last`;
  const byLastAired = sql`${shows.lastAirDate} desc nulls last`;
  const popular = sql`${shows.tmdbPopularity} desc nulls last`;
  // "Most reviewed": how many people rated it (IMDb votes, else Rotten Tomatoes audience count). Not a score, so a spoiler-free user keeps it.
  const reviewCount = sql`coalesce(${showRatings.imdbVotes}, ${showRatings.rtAudienceCount})`;
  const orderBy: SQL[] = (() => {
    if (soon) {
      const bySoonest = [asc(shows.nextSeasonAirDate), popular, tie];
      switch (f.sort) {
        case "popular": return [popular, tie];
        case "tomatometer": return [sql`${critic} desc nulls last`, ...bySoonest];
        case "popcornmeter": return [sql`${audience} desc nulls last`, ...bySoonest];
        case "imdb": return [sql`${imdb} desc nulls last`, ...bySoonest];
        case "title": return [asc(shows.sortName), asc(shows.tmdbId)];
        default: return bySoonest;
      }
    }
    switch (f.sort) {
      case "popular": return [popular, tie];
      case "tomatometer": return [sql`${critic} desc nulls last`, byNewest, byLastAired, tie];
      case "popcornmeter": return [sql`${audience} desc nulls last`, byNewest, byLastAired, tie];
      case "imdb": return [sql`${imdb} desc nulls last`, byNewest, byLastAired, tie];
      case "reviews": return [sql`${reviewCount} desc nulls last`, byNewest, byLastAired, tie];
      case "title": return [asc(shows.sortName), asc(shows.tmdbId)];
      default: return [byNewest, byLastAired, tie]; // newest season premiere first
    }
  })();

  return { conds, orderBy, limit, offset, pageNo, soon };
}

export async function queryShows(db: AnyDb, f: ShowFilters, scope: ShowScope = "now", page = 1, opts: ShowQueryOpts): Promise<ShowPage> {
  const { conds, orderBy, limit, offset, pageNo, soon } = showPlan(db, f, scope, page, opts);
  const rows = await db
    .select(SHOW_ITEM_COLUMNS)
    .from(shows)
    .innerJoin(titleCountry, tcOn("tv", shows.tmdbId, opts.country))
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(and(...conds))
    .orderBy(...orderBy)
    .limit(limit + 1)
    .offset(offset);
  const hasMore = rows.length > limit;
  return { items: await toShowItems(db, rows.slice(0, limit), f, opts.country, { soon }), hasMore, page: pageNo };
}

/** How many shows match the filters (sorting is irrelevant). */
export async function countShows(db: AnyDb, f: ShowFilters, country: CountryCode, scope: ShowScope = "now", userId?: string | null, since?: string | null): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(shows)
    .innerJoin(titleCountry, tcOn("tv", shows.tmdbId, country))
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    // `since` ("YYYY-MM-DD"): shows that arrived after that day (the "N new" of a smart list; Now only): the later of the latest season's premiere and the day we first saw it available.
    .where(and(...filterConds(db, f, scope, { userId, country }), since ? sql`${SHOW_ARRIVAL} > ${since}` : undefined));
  return r?.n ?? 0;
}

/** Listed shows by id, in the order given (not listed ids are skipped, unless `includeUnlisted`: shelves / lists). */
export async function getShowsByIds(db: AnyDb, ids: number[], t: Thresholds, opts: { country: CountryCode; includeUnlisted?: boolean }): Promise<ShowItem[]> {
  if (!ids.length) return [];
  const rows = await db
    .select(SHOW_ITEM_COLUMNS)
    .from(shows)
    .leftJoin(titleCountry, tcOn("tv", shows.tmdbId, opts.country))
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(and(opts.includeUnlisted ? eq(shows.adult, false) : eq(titleCountry.isListed, true), inArray(shows.tmdbId, ids)));
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => order.get(a.tmdbId)! - order.get(b.tmdbId)!);
  return toShowItems(db, rows, t, opts.country);
}

/**
 * "More like this": shows we list and can be watched now. TMDB's recommendations (stored on the show) first, then listed shows with the
 * most genres in common (same original language first on ties, better Tomatometer next). See `pickSimilar`.
 */
export async function getSimilarShows(db: AnyDb, showId: number, t: Thresholds, country: CountryCode, limit = 6, userId?: string | null): Promise<ShowItem[]> {
  return getShowsByIds(db, await similarShowIds(db, showId, t, country, limit, userId), t, { country });
}

/** The ids behind getSimilarShows, best first, without loading the shows (one or two small queries; for callers that filter the ids further). */
export async function similarShowIds(db: AnyDb, showId: number, t: Thresholds, country: CountryCode, limit = 6, userId?: string | null): Promise<number[]> {
  const [me] = await db.select({ language: shows.originalLanguage, recommended: shows.recommendedIds }).from(shows).where(eq(shows.tmdbId, showId));
  if (!me) return [];
  const genreIds = (await db.select({ id: showGenres.genreId }).from(showGenres).where(eq(showGenres.showId, showId))).map((g) => g.id);
  const recommended = me.recommended ?? [];
  const sharesGenre = genreIds.length ? sql`${shows.tmdbId} in (select show_id from show_genres where genre_id in (${sql.join(genreIds.map((g) => sql`${g}`), sql`, `)}))` : undefined;
  const pool = or(sharesGenre, recommended.length ? inArray(shows.tmdbId, recommended) : undefined);
  if (!pool) return [];
  const rows = await db
    .select({
      id: shows.tmdbId,
      language: shows.originalLanguage,
      rtCritic: showRatings.rtCritic,
      rtCriticCount: showRatings.rtCriticCount,
      genreIds: sql<number[]>`coalesce(array(select genre_id from show_genres where show_id = ${shows.tmdbId}), '{}')`,
    })
    .from(shows)
    .innerJoin(titleCountry, tcOn("tv", shows.tmdbId, country))
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(and(showNowCond(), showReviewedCond(t), sql`${shows.tmdbId} <> ${showId}`, pool, userId ? notInterestedCond(userId, "tv", shows.tmdbId) : undefined));
  return pickSimilar({
    id: showId,
    genreIds,
    language: me.language,
    recommendedIds: recommended,
    similarIds: [],
    candidates: rows.map((r) => ({ id: r.id, language: r.language, genreIds: r.genreIds, score: !t.hideRatings && (r.rtCriticCount ?? 0) >= t.minCritics ? r.rtCritic : null })),
    limit,
  });
}

/** Genres and where-to-watch (grouped stream / free / rent / buy, services in display order) for some shows. */
export async function loadShowGenresAndWhere(db: AnyDb, ids: number[], country: CountryCode) {
  const [genreRows, offerRows] = await Promise.all([
    db
      .select({ showId: showGenres.showId, name: tvGenres.name })
      .from(showGenres)
      .innerJoin(tvGenres, eq(tvGenres.id, showGenres.genreId))
      .where(inArray(showGenres.showId, ids))
      .orderBy(asc(tvGenres.name)),
    db
      .select({
        showId: showAvailability.showId,
        type: showAvailability.type,
        providerId: providers.id,
        providerName: providers.name,
        providerLogo: providers.logoPath,
        serviceKey: services.key,
        serviceName: services.name,
        serviceLogo: services.logoPath,
        sortOrder: services.sortOrder,
      })
      .from(showAvailability)
      .innerJoin(providers, eq(providers.id, showAvailability.providerId))
      .leftJoin(services, eq(services.key, providers.serviceKey))
      .where(and(inArray(showAvailability.showId, ids), eq(showAvailability.country, country))),
  ]);
  const genresBy = new Map<number, string[]>();
  for (const g of genreRows) (genresBy.get(g.showId) ?? genresBy.set(g.showId, []).get(g.showId)!).push(g.name);

  const groupOf = (t: string): WhereGroup["type"] => (t === "flatrate" ? "stream" : t === "free" || t === "ads" ? "free" : (t as "rent" | "buy"));
  const order: WhereGroup["type"][] = ["stream", "free", "rent", "buy"];
  type Svc = { key: string; name: string; logoPath: string | null; o: number };
  const offersBy = new Map<number, Map<WhereGroup["type"], Map<string, Svc>>>();
  for (const o of offerRows) {
    const m = offersBy.get(o.showId) ?? offersBy.set(o.showId, new Map()).get(o.showId)!;
    const g = m.get(groupOf(o.type)) ?? m.set(groupOf(o.type), new Map()).get(groupOf(o.type))!;
    const key = o.serviceKey ?? `p${o.providerId}`;
    if (!g.has(key)) g.set(key, { key, name: o.serviceName ?? o.providerName, logoPath: o.serviceLogo ?? o.providerLogo, o: o.sortOrder ?? 1000 });
  }
  // Live-TV bundles (Philo, YouTube TV, ...) are dropped from a show's logos when it is also on a real service.
  const hasReal = (id: number) => [...(offersBy.get(id)?.values() ?? [])].some((g) => [...g.values()].some((x) => !isLiveTvService(x.name)));
  const whereFor = (id: number): WhereGroup[] =>
    order.flatMap((type) => {
      const g = offersBy.get(id)?.get(type);
      if (!g) return [];
      const real = hasReal(id);
      const list = [...g.values()].filter((x) => !real || !isLiveTvService(x.name)).sort((a, b) => a.o - b.o || a.name.localeCompare(b.name));
      if (!list.length) return [];
      return [{ type, services: list.map(({ key, name, logoPath }) => ({ key, name, logoPath, url: tmdbShowWatchUrl(id, country), direct: false })) }];
    });
  return { genresBy, whereFor };
}

export type ShowFilterOptions = {
  /**
   * Services with at least one listed show on them: featured first, then their display order. `matchCount` = how many shows pass the
   * *other* filters (everything but services) and are on that service (Coming soon: already on it, or airing on that network).
   */
  services: { key: string; name: string; logoPath: string | null; isFeatured: boolean; brandColor: string | null; matchCount: number }[];
  genres: { id: number; name: string; showCount: number }[];
  /** Original languages of the shows in scope, most common first. */
  languages: { code: string; count: number }[];
};

/** Services, genres and languages for the filter controls of a page (Now or Coming soon). */
export async function getShowFilterOptions(db: AnyDb, country: CountryCode, f?: ShowFilters, scope: ShowScope = "now", userId?: string | null): Promise<ShowFilterOptions> {
  const soon = scope === "soon";
  const filters = f ?? undefined;
  // The counts leave out the signed-in user's "Not interested" shows and the shows the review-count rule hides, like the list itself.
  const baseScope = soon ? showSoonCond(todayIn(country)) : and(showNowCond(), filters ? showReleasedCond(filters) : undefined, filters ? showReviewedCond(filters, todayIn(country)) : undefined)!;
  const inScope = userId ? and(baseScope, notInterestedCond(userId, "tv", shows.tmdbId))! : baseScope;
  const otherConds = filters ? filterConds(db, filters, scope, { skipServices: true, userId, country }) : [inScope];
  const dbTypes = filters ? dbTypesOf(filters) : new Set<string>();
  const showCount = sql<number>`count(distinct ${shows.tmdbId})::int`;
  const langCount = sql<number>`count(*)::int`;

  const svcQuery = db
    .select({ key: services.key, name: services.name, logoPath: services.logoPath, isFeatured: services.isFeatured, brandColor: services.brandColor })
    .from(services)
    // The featured services are in everyone's list (even where they have nothing); the rest only where they have listed shows.
    .where(
      or(
        eq(services.isFeatured, true),
        filters?.services.length ? inArray(services.key, filters.services) : undefined, // already picked: kept, under its real name
        exists(
          db
            .select({ one: sql`1` })
            .from(providers)
            .innerJoin(showAvailability, and(eq(showAvailability.providerId, providers.id), eq(showAvailability.country, country)))
            .innerJoin(titleCountry, and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, showAvailability.showId), eq(titleCountry.country, country), eq(titleCountry.isListed, true)))
            .where(eq(providers.serviceKey, services.key)),
        ),
      ),
    )
    .orderBy(desc(services.isFeatured), asc(services.sortOrder), asc(services.name));

  const matchCounts = async (): Promise<Map<string | null, number>> => {
    if (soon) {
      // The Coming soon set is small: count in memory (a show counts once per service it's on or airs on).
      const rows = await db
        .select({ id: shows.tmdbId, networks: shows.networks })
        .from(shows)
        .innerJoin(titleCountry, tcOn("tv", shows.tmdbId, country))
        .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
        .where(and(...otherConds));
      if (!rows.length) return new Map();
      const avail = await db
        .selectDistinct({ id: showAvailability.showId, key: providers.serviceKey })
        .from(showAvailability)
        .innerJoin(providers, eq(providers.id, showAvailability.providerId))
        .where(and(inArray(showAvailability.showId, rows.map((r) => r.id)), eq(showAvailability.country, country)));
      const keys = new Map<number, Set<string>>();
      for (const r of rows) keys.set(r.id, new Set((r.networks ?? []).flatMap((n) => (n.service ? [n.service] : []))));
      for (const a of avail) if (a.key) keys.get(a.id)?.add(a.key);
      const out = new Map<string | null, number>();
      for (const set of keys.values()) for (const k of set) out.set(k, (out.get(k) ?? 0) + 1);
      return out;
    }
    // Distinct (service, show) pairs first, then counted: a hash aggregate instead of count(distinct).
    const pairs = db
      .selectDistinct({ key: providers.serviceKey, id: shows.tmdbId })
      .from(providers)
      .innerJoin(showAvailability, and(eq(showAvailability.providerId, providers.id), eq(showAvailability.country, country), dbTypes.size ? inArray(showAvailability.type, [...dbTypes] as never[]) : undefined))
      .innerJoin(shows, eq(shows.tmdbId, showAvailability.showId))
      .innerJoin(titleCountry, tcOn("tv", shows.tmdbId, country))
      .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
      .where(and(...otherConds))
      .as("match_pairs");
    const rows = await db.select({ key: pairs.key, n: sql<number>`count(*)::int` }).from(pairs).groupBy(pairs.key);
    return new Map(rows.map((r) => [r.key, r.n]));
  };

  const [svc, matches, gen, langs] = await Promise.all([
    svcQuery,
    matchCounts(),
    db
      .select({ id: tvGenres.id, name: tvGenres.name, showCount })
      .from(tvGenres)
      .innerJoin(showGenres, eq(showGenres.genreId, tvGenres.id))
      .innerJoin(shows, eq(shows.tmdbId, showGenres.showId))
      .innerJoin(titleCountry, tcOn("tv", shows.tmdbId, country))
      .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
      .where(inScope)
      .groupBy(tvGenres.id, tvGenres.name)
      .orderBy(asc(tvGenres.name)),
    db
      .select({ code: shows.originalLanguage, count: langCount })
      .from(shows)
      .innerJoin(titleCountry, tcOn("tv", shows.tmdbId, country))
      .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
      .where(and(inScope, sql`${shows.originalLanguage} is not null`))
      .groupBy(shows.originalLanguage)
      .orderBy(desc(langCount)),
  ]);
  return {
    // Live-TV bundles aren't offered in the services strip (see isLiveTvService).
    services: svc.filter((x) => !isLiveTvService(x.name)).map((x) => ({ ...x, brandColor: safeColor(brandColorFor(x.key, x.brandColor)), matchCount: matches.get(x.key) ?? 0 })),
    genres: gen.map((g) => ({ id: g.id, name: g.name, showCount: g.showCount })),
    languages: langs.flatMap((l) => (l.code ? [{ code: l.code, count: l.count }] : [])),
  };
}

export type ShowDetail = {
  tmdbId: number;
  imdbId: string | null;
  name: string;
  originalName: string | null;
  tagline: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  posterColor: string | null;
  /** Dominant / accent / shadow colors of the poster (null until computed). */
  posterPalette: PosterPalette | null;
  trailerKey: string | null;
  originalLanguage: string | null;
  firstAirDate: string | null;
  lastAirDate: string | null;
  /** "2022–present" / "2019–2024" / "2019". */
  years: string | null;
  /** TMDB status: Returning Series / Ended / Canceled / In Production / Planned / Pilot. */
  status: string | null;
  /** Scripted / Reality / Documentary / Miniseries / … */
  type: string | null;
  /** Seasons that have aired (specials excluded), episodes of those; null until the first season airs. */
  seasons: number | null;
  episodes: number | null;
  /** Every season with its premiere date (specials excluded, announced ones included): "S1 Jun 2022 · S2 Jun 2023 …". */
  seasonList: schema.ShowSeason[];
  episodeRunTime: number | null;
  contentRating: string | null;
  networks: schema.ShowNetwork[];
  createdBy: { id: number; name: string }[];
  originCountry: string[];
  latestSeason: { number: number; airDate: string } | null;
  nextSeason: { number: number; airDate: string } | null;
  nextEpisodeAirDate: string | null;
  /** Hero status line: "Ended · Latest season Jun 25, 2026", "Season 3 premieres Mar 4", "Season 4 airing · New episode Dec 2", … */
  runLine: string | null;
  /** The chip the poster card shows (Now) and the Coming soon info (null without an announced date). */
  chip: string;
  soon: ShowSoon | null;
  isListed: boolean;
  isAvailable: boolean;
  adult: boolean;
  detailsFetchedAt: Date | null;
  genres: string[];
  genreIds: number[];
  where: WhereGroup[];
  tomatometer: ScoreView;
  popcornmeter: ScoreView;
  imdb: ScoreView;
  metacritic: { value: number | null; count: number | null };
  /** RT path, e.g. "/tv/severance" (prefix with https://www.rottentomatoes.com). */
  rtUrl: string | null;
  ratingsFetchedAt: Date | null;
  ratingsNextRefreshAt: Date | null;
};

/**
 * One show with everything we store about it. Null when it doesn't exist (or is adult).
 * `fetchIfMissing` (default true): an id we've never seen is fetched from TMDB and stored first (`ensureShowBudgeted`: at most 300 new
 * shows per UTC day in total, unknown ids remembered for 10 minutes), so any valid show id opens; it is only *listed* when it passes the
 * catalog rules. A page that needs to tell "unknown" from "daily budget spent" calls `ensureShowBudgeted` itself first.
 */
export async function getShowDetail(db: AnyDb, id: number, t: Thresholds, country: CountryCode, opts: { fetchIfMissing?: boolean } = {}): Promise<ShowDetail | null> {
  const read = async () => (await db.select({ s: shows, r: showRatings, c: titleCountry }).from(shows).leftJoin(titleCountry, tcOn("tv", shows.tmdbId, country)).leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId)).where(eq(shows.tmdbId, id)))[0];
  let r = await read();
  if (!r && (opts.fetchIfMissing ?? true)) {
    if ((await ensureShowBudgeted(db as never, id)) === "ok") r = await read();
  }
  if (!r || r.s.adult) return null;
  const { s } = r;
  const rt = r.r;
  const c = r.c;
  const today = todayIn(country);
  const { genresBy, whereFor } = await loadShowGenresAndWhere(db, [id], country);
  const genreIds = (await db.select({ id: showGenres.genreId }).from(showGenres).where(eq(showGenres.showId, id))).map((g) => g.id);
  const dates = {
    latestSeasonNumber: s.latestSeasonNumber, latestSeasonAirDate: s.latestSeasonAirDate, nextSeasonNumber: s.nextSeasonNumber,
    nextSeasonAirDate: s.nextSeasonAirDate, nextEpisodeAirDate: s.nextEpisodeAirDate, status: s.status,
  };
  return {
    tmdbId: s.tmdbId,
    imdbId: s.imdbId,
    name: s.name,
    originalName: s.originalName,
    tagline: s.tagline,
    overview: s.overview,
    posterPath: s.posterPath,
    backdropPath: s.backdropPath,
    posterColor: safeColor(s.posterColor),
    posterPalette: safePalette(s.posterPalette),
    trailerKey: isYoutubeKey(s.trailerKey) ? s.trailerKey : null,
    originalLanguage: s.originalLanguage,
    firstAirDate: s.firstAirDate,
    lastAirDate: s.lastAirDate,
    years: showYears(s, today),
    status: s.status,
    type: s.type,
    seasons: s.numberOfSeasons,
    episodes: s.numberOfEpisodes,
    seasonList: s.seasons ?? [],
    episodeRunTime: s.episodeRunTime,
    contentRating: c?.certification ?? null,
    networks: s.networks ?? [],
    createdBy: s.createdBy ?? [],
    originCountry: s.originCountry ?? [],
    latestSeason: s.latestSeasonNumber !== null && s.latestSeasonAirDate ? { number: s.latestSeasonNumber, airDate: s.latestSeasonAirDate } : null,
    nextSeason: s.nextSeasonAirDate ? { number: s.nextSeasonNumber ?? 1, airDate: s.nextSeasonAirDate } : null,
    nextEpisodeAirDate: s.nextEpisodeAirDate,
    runLine: showRunLine(dates, today),
    chip: showChip(dates, today).label,
    soon: showSoon(dates, today),
    isListed: c?.isListed ?? false,
    isAvailable: c?.isAvailable ?? false,
    adult: s.adult,
    detailsFetchedAt: s.detailsFetchedAt,
    genres: genresBy.get(id) ?? [],
    genreIds,
    where: whereFor(id),
    tomatometer: scoreView(rt?.rtCritic, rt?.rtCriticCount, t.minCritics, t.hideRatings),
    popcornmeter: scoreView(rt?.rtAudience, rt?.rtAudienceCount, t.minAudience, t.hideRatings),
    imdb: scoreView(rt?.imdbRating, rt?.imdbVotes, t.minVotes, t.hideRatings),
    metacritic: t.hideRatings ? { value: null, count: null } : { value: rt?.metacritic ?? null, count: rt?.metacriticCount ?? null },
    // The RT page (a score link) is a spoiler link too.
    rtUrl: t.hideRatings ? null : (rt?.rtUrl ?? null),
    ratingsFetchedAt: rt?.fetchedAt ?? null,
    ratingsNextRefreshAt: rt?.nextRefreshAt ?? null,
  };
}
