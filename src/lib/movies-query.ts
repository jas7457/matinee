import "server-only";
import { and, asc, type AnyColumn, desc, eq, exists, gte, inArray, sql, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { MovieFilters } from "./movie-filters";
import { pickWatchUrl } from "./watch-links";

const { movies, ratings, availability, providers, services, genres, movieGenres, watchLinks } = schema;

type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;

export const PAGE_SIZE = 24;

export type ScoreView = {
  value: number | null;
  count: number | null;
  /** Has a score, but its count is under the threshold: show faded, treat as no score. */
  faded: boolean;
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

export type MovieItem = {
  tmdbId: number;
  title: string;
  posterPath: string | null;
  runtime: number | null;
  usTheatricalDate: string | null;
  homeReleaseDate: string | null;
  genres: string[];
  tomatometer: ScoreView;
  popcornmeter: ScoreView;
  imdb: ScoreView;
  where: WhereGroup[];
};

export type MoviePage = { items: MovieItem[]; hasMore: boolean };

/** Score only counts when its review count reaches the threshold. */
function effective(score: AnyColumn, count: AnyColumn, min: number) {
  return sql<number | null>`case when coalesce(${count}, 0) >= ${min} then ${score} end`;
}

function scoreView(value: number | null, count: number | null, min: number): ScoreView {
  if (value === null || value === undefined) return { value: null, count: count ?? null, faded: false };
  return { value, count: count ?? null, faded: (count ?? 0) < min };
}

export async function queryMovies(
  db: AnyDb,
  f: MovieFilters,
  opts: { offset?: number; limit?: number } = {},
): Promise<MoviePage> {
  const limit = Math.min(Math.max(opts.limit ?? PAGE_SIZE, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);

  const critic = effective(ratings.rtCritic, ratings.rtCriticCount, f.minCritics);
  const audience = effective(ratings.rtAudience, ratings.rtAudienceCount, f.minAudience);
  const imdb = effective(ratings.imdbRating, ratings.imdbVotes, f.minVotes);

  const conds: (SQL | undefined)[] = [eq(movies.isListed, true)];

  // Availability: services and "how you watch" must match the same offer.
  const dbTypes = new Set<string>();
  for (const t of f.types) {
    if (t === "subscription") dbTypes.add("flatrate");
    else if (t === "free") {
      dbTypes.add("free");
      dbTypes.add("ads");
    } else dbTypes.add(t);
  }
  if (f.services.length || dbTypes.size) {
    conds.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(availability)
          .innerJoin(providers, eq(providers.id, availability.providerId))
          .where(
            and(
              eq(availability.movieId, movies.tmdbId),
              f.services.length ? inArray(providers.serviceKey, f.services) : undefined,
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
  if (f.minRt !== null) conds.push(gte(critic, f.minRt));
  if (f.minPop !== null) conds.push(gte(audience, f.minPop));
  if (f.minImdb !== null) conds.push(gte(imdb, f.minImdb));

  const byNewest = sql`${movies.homeReleaseDate} desc nulls last`;
  const tie = desc(movies.tmdbId);
  const orderBy: SQL[] = (() => {
    switch (f.sort) {
      case "theatrical":
        return [sql`${movies.usTheatricalDate} desc nulls last`, byNewest, tie];
      case "tomatometer":
        return [sql`${critic} desc nulls last`, byNewest, tie];
      case "popcornmeter":
        return [sql`${audience} desc nulls last`, byNewest, tie];
      case "imdb":
        return [sql`${imdb} desc nulls last`, byNewest, tie];
      case "title":
        return [asc(movies.sortTitle), asc(movies.tmdbId)];
      default:
        return [byNewest, tie];
    }
  })();

  const rows = await db
    .select({
      tmdbId: movies.tmdbId,
      title: movies.title,
      posterPath: movies.posterPath,
      runtime: movies.runtime,
      usTheatricalDate: movies.usTheatricalDate,
      homeReleaseDate: movies.homeReleaseDate,
      rtCritic: ratings.rtCritic,
      rtCriticCount: ratings.rtCriticCount,
      rtAudience: ratings.rtAudience,
      rtAudienceCount: ratings.rtAudienceCount,
      imdbRating: ratings.imdbRating,
      imdbVotes: ratings.imdbVotes,
    })
    .from(movies)
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(and(...conds))
    .orderBy(...orderBy)
    .limit(limit + 1)
    .offset(offset);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (!page.length) return { items: [], hasMore: false };
  const ids = page.map((r) => r.tmdbId);

  const { genresBy, whereFor } = await loadGenresAndWhere(db, ids);

  const items: MovieItem[] = page.map((r) => ({
    tmdbId: r.tmdbId,
    title: r.title,
    posterPath: r.posterPath,
    runtime: r.runtime,
    usTheatricalDate: r.usTheatricalDate,
    homeReleaseDate: r.homeReleaseDate,
    genres: genresBy.get(r.tmdbId) ?? [],
    tomatometer: scoreView(r.rtCritic, r.rtCriticCount, f.minCritics),
    popcornmeter: scoreView(r.rtAudience, r.rtAudienceCount, f.minAudience),
    imdb: scoreView(r.imdbRating, r.imdbVotes, f.minVotes),
    where: whereFor(r.tmdbId),
  }));

  return { items, hasMore };
}

/** Genres and where-to-watch (grouped stream/free/rent/buy, services in display order) for some movies. */
export async function loadGenresAndWhere(db: AnyDb, ids: number[]) {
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
      .where(inArray(availability.movieId, ids)),
    db
      .select({ movieId: watchLinks.movieId, serviceKey: watchLinks.serviceKey, type: watchLinks.type, link: watchLinks.link })
      .from(watchLinks)
      .where(inArray(watchLinks.movieId, ids)),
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
            ...pickWatchUrl(linksBy.get(`${id}|${key}`), type === "stream" ? "flatrate" : type, id),
          })),
        },
      ];
    });
  return { genresBy, whereFor };
}

export type FilterOptions = {
  /** Services with at least one listed movie: featured first, then by number of movies. */
  services: { key: string; name: string; logoPath: string | null; isFeatured: boolean; movieCount: number }[];
  genres: { id: number; name: string }[];
  /** Original languages of listed movies, most common first. */
  languages: { code: string; count: number }[];
};

/** Services that have listed movies (featured first, then most movies) and genres, for the filter controls. */
export async function getFilterOptions(db: AnyDb): Promise<FilterOptions> {
  const movieCount = sql<number>`count(distinct ${movies.tmdbId})::int`;
  const langCount = sql<number>`count(*)::int`;
  const [svc, gen, langs] = await Promise.all([
    db
      .select({
        key: services.key,
        name: services.name,
        logoPath: services.logoPath,
        isFeatured: services.isFeatured,
        movieCount,
      })
      .from(services)
      .innerJoin(providers, eq(providers.serviceKey, services.key))
      .innerJoin(availability, eq(availability.providerId, providers.id))
      .innerJoin(movies, and(eq(movies.tmdbId, availability.movieId), eq(movies.isListed, true)))
      .groupBy(services.key, services.name, services.logoPath, services.isFeatured, services.sortOrder)
      .orderBy(desc(services.isFeatured), asc(services.sortOrder), desc(movieCount), asc(services.name)),
    db.select({ id: genres.id, name: genres.name }).from(genres).orderBy(asc(genres.name)),
    db
      .select({ code: movies.originalLanguage, count: langCount })
      .from(movies)
      .where(and(eq(movies.isListed, true), sql`${movies.originalLanguage} is not null`))
      .groupBy(movies.originalLanguage)
      .orderBy(desc(langCount)),
  ]);
  return {
    services: svc,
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
  runtime: number | null;
  usTheatricalDate: string | null;
  homeReleaseDate: string | null;
  isListed: boolean;
  genres: string[];
  where: WhereGroup[];
  tomatometer: ScoreView;
  popcornmeter: ScoreView;
  imdb: ScoreView;
  metacritic: { value: number | null; count: number | null };
  letterboxd: { value: number | null; count: number | null };
  tmdb: { value: number | null; count: number | null };
  rtUrl: string | null;
  ratingsFetchedAt: Date | null;
};

/** One movie with everything we store about it (null if unknown). */
export async function getMovieDetail(
  db: AnyDb,
  id: number,
  t: { minCritics: number; minAudience: number; minVotes: number },
): Promise<MovieDetail | null> {
  const [r] = await db
    .select({ m: movies, r: ratings })
    .from(movies)
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(eq(movies.tmdbId, id));
  if (!r) return null;
  const { m } = r;
  const rt = r.r;
  const { genresBy, whereFor } = await loadGenresAndWhere(db, [id]);
  return {
    tmdbId: m.tmdbId,
    imdbId: m.imdbId,
    title: m.title,
    overview: m.overview,
    posterPath: m.posterPath,
    backdropPath: m.backdropPath,
    runtime: m.runtime,
    usTheatricalDate: m.usTheatricalDate,
    homeReleaseDate: m.homeReleaseDate,
    isListed: m.isListed,
    genres: genresBy.get(id) ?? [],
    where: whereFor(id),
    tomatometer: scoreView(rt?.rtCritic ?? null, rt?.rtCriticCount ?? null, t.minCritics),
    popcornmeter: scoreView(rt?.rtAudience ?? null, rt?.rtAudienceCount ?? null, t.minAudience),
    imdb: scoreView(rt?.imdbRating ?? null, rt?.imdbVotes ?? null, t.minVotes),
    metacritic: { value: rt?.metacritic ?? null, count: rt?.metacriticCount ?? null },
    letterboxd: { value: rt?.letterboxd ?? null, count: rt?.letterboxdVotes ?? null },
    tmdb: { value: rt?.tmdbScore ?? null, count: rt?.tmdbVotes ?? null },
    rtUrl: rt?.rtUrl ?? null,
    ratingsFetchedAt: rt?.fetchedAt ?? null,
  };
}
