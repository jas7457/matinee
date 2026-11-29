import "server-only";
import { cacheLife } from "next/cache";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { movies, shows, movieGenres } from "@/db/schema";
import { uniqueServices } from "@/components/movie-card";
import { scoreSpecs } from "@/components/scores";
import { parseFilters, type RawParams } from "./movie-filters";
import { getMoviesByIds, getSimilarMovies, queryMovies, type MovieItem } from "./movies-query";
import { parseShowFilters } from "./show-filters";
import { getShowsByIds, getSimilarShows, queryShows, type ShowItem } from "./shows-query";
import { getNotInterestedIds } from "./not-interested";
import { getTmdbRelatedIds } from "./tmdb-similar";
import type { SectionData, SectionItem } from "./home-sections";

/**
 * LAB ONLY (design lab "home sections", `?lab=sections-a|b`): builds the rows with real titles from our database. Trending is TMDB's
 * weekly trending (one cached call per media type) intersected with what the page lists; Popular is our own query sorted by TMDB
 * popularity; Because-you-liked uses the same similar-titles logic as "More like this" seeded by a popular title (the lab has no
 * signed-in user); Friends are MOCKED names over real titles. Nothing here is used by the real pages.
 */

async function tmdbTrendingIds(media: "movie" | "tv"): Promise<number[]> {
  "use cache";
  cacheLife("hours");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) return [];
  try {
    const pages = await Promise.all(
      [1, 2].map(async (p) => {
        const res = await fetch(`https://api.themoviedb.org/3/trending/${media}/week?language=en-US&page=${p}`, { headers: { Authorization: `Bearer ${token}`, accept: "application/json" } });
        if (!res.ok) return [];
        return ((await res.json()) as { results?: { id: number }[] }).results?.map((r) => r.id) ?? [];
      }),
    );
    return pages.flat();
  } catch {
    return [];
  }
}

type Where = Pick<MovieItem, "where">;

function best(m: Pick<MovieItem, "tomatometer" | "popcornmeter" | "imdb">): SectionItem["score"] {
  const specs = scoreSpecs(m).filter((s) => !s.faded);
  const s = specs.find((x) => x.key === "tomatometer") ?? specs.find((x) => x.key === "imdb") ?? specs[0];
  return s ? { key: s.key, text: s.text, value: s.value } : null;
}

function serviceMeta(m: Where, fallback: string): Pick<SectionItem, "meta" | "logo"> {
  const svcs = uniqueServices(m);
  if (!svcs.length) return { meta: fallback };
  return { meta: svcs.length > 1 ? `${svcs[0].name} +${svcs.length - 1}` : svcs[0].name, logo: { name: svcs[0].name, path: svcs[0].logoPath } };
}

const fromMovie = (m: MovieItem, extra: Partial<SectionItem> = {}): SectionItem => ({
  key: `m${m.tmdbId}`,
  media: "movie",
  id: m.tmdbId,
  title: m.title,
  posterPath: m.posterPath,
  score: best(m),
  ...serviceMeta(m, m.genres[0] ?? "Movie"),
  ...extra,
});

const fromShow = (s: ShowItem, extra: Partial<SectionItem> = {}): SectionItem => ({
  key: `t${s.tmdbId}`,
  media: "tv",
  id: s.tmdbId,
  title: s.name,
  posterPath: s.posterPath,
  score: best(s),
  ...serviceMeta(s, s.genres[0] ?? "Show"),
  ...extra,
});

const FRIENDS = ["Sarah", "Tom", "Priya", "Marcus", "Dana", "Leo"];
const friendLine = (i: number) => {
  const n = FRIENDS[i % FRIENDS.length];
  return [`${n} ★4.5`, `${n} is watching`, `${n} + 2 friends`, `${n} ★4`, `${n} wants to watch`, `${n} ★3.5`][i % 6];
};

type Scope = "home" | "theaters" | "tv";

export async function loadLabSections(scope: Scope, params: Record<string, string>, signedOut: boolean, userId?: string | null): Promise<SectionData[]> {
  // Signed in: Not interested titles are left out of every row (queries get the id; the TMDB trending list is post-filtered).
  const [niMovies, niShows] = userId ? await Promise.all([getNotInterestedIds(db, userId, "movie"), getNotInterestedIds(db, userId, "tv")]) : [new Set<number>(), new Set<number>()];
  const services = params.services ? params.services.split(",").filter(Boolean) : [];
  const raw: RawParams = { ...params, sort: "popular" };

  if (scope === "tv") {
    const f = parseShowFilters(raw);
    const [trendIds, pop] = await Promise.all([tmdbTrendingIds("tv"), queryShows(db, f, "now", 1, { limit: 14, userId })]);
    const trending = (await getShowsByIds(db, trendIds, f)).filter((s) => !niShows.has(s.tmdbId) && s.where.length && (!services.length || uniqueServices(s).some((x) => services.includes(x.key)))).slice(0, 14);
    const [seed] = await db.select({ id: shows.tmdbId, name: shows.name }).from(shows).where(and(eq(shows.isListed, true), eq(shows.isAvailable, true))).orderBy(desc(shows.tmdbPopularity)).offset(3).limit(1);
    const similar = seed ? await getSimilarShows(db, seed.id, f, 14, userId) : [];
    const out: SectionData[] = [
      { key: "trending", title: "Trending this week", tab: "Trending", note: "Updated daily", items: trending.map((s, i) => fromShow(s, { rank: i + 1 })) },
      { key: "popular", title: services.length ? "Popular on your services" : "Popular right now", tab: "Popular", note: services.length ? "Most popular right now" : "Across all services", items: pop.items.map((s) => fromShow(s)) },
    ];
    if (!signedOut) {
      out.push({ key: "because", title: seed ? `Because you liked ${seed.name}` : "Because you liked …", tab: seed ? `Because you liked ${seed.name}` : "Because you liked …", note: "You rated it ★4.5", items: similar.map((s) => fromShow(s)) });
      out.push({ key: "friends", title: "Friends are watching", tab: "Friends", note: "Last 2 weeks", items: [...pop.items].reverse().slice(0, 10).map((s, i) => fromShow(s, { meta: friendLine(i), logo: null })) });
    }
    return out;
  }

  const f = parseFilters(raw, scope);
  const [trendIds, pop] = await Promise.all([tmdbTrendingIds("movie"), queryMovies(db, f, { scope, limit: 14, userId })]);
  const trendMovies = await getMoviesByIds(db, trendIds, f);
  let trending = trendMovies.filter((m) => !niMovies.has(m.tmdbId));
  if (scope === "theaters") {
    const live = new Set((await db.select({ id: movies.tmdbId }).from(movies).where(and(inArray(movies.tmdbId, trendIds), eq(movies.inTheaters, true)))).map((r) => r.id));
    trending = trending.filter((m) => live.has(m.tmdbId));
  } else {
    trending = trending.filter((m) => m.atHome && (!services.length || uniqueServices(m).some((x) => services.includes(x.key))));
  }
  trending = trending.slice(0, 14);

  const seedWhere = scope === "theaters" ? eq(movies.inTheaters, true) : eq(movies.isListed, true);
  const [seed] = await db
    .select({ id: movies.tmdbId, title: movies.title, language: movies.originalLanguage })
    .from(movies)
    .where(seedWhere)
    .orderBy(desc(movies.tmdbPopularity))
    .offset(2)
    .limit(1);
  let similar: MovieItem[] = [];
  if (seed) {
    const genreIds = (await db.select({ id: movieGenres.genreId }).from(movieGenres).where(eq(movieGenres.movieId, seed.id))).map((g) => g.id);
    similar = await getSimilarMovies(db, { tmdbId: seed.id, originalLanguage: seed.language, genreIds }, await getTmdbRelatedIds(seed.id), f, 24, userId);
    similar = scope === "theaters" ? similar : similar.filter((m) => m.atHome && (!services.length || uniqueServices(m).some((x) => services.includes(x.key))));
    similar = similar.slice(0, 14);
  }
  const popNote = scope === "theaters" ? "Most popular in theaters" : services.length ? "Most popular right now" : "Across all services";
  const out: SectionData[] = [
    { key: "trending", title: "Trending this week", tab: "Trending", note: "Updated daily", items: trending.map((m, i) => fromMovie(m, { rank: i + 1, ...(scope === "theaters" ? { meta: m.theatersLabel, logo: null } : null) })) },
    { key: "popular", title: scope === "theaters" ? "Popular in theaters" : services.length ? "Popular on your services" : "Popular right now", tab: "Popular", note: popNote, items: pop.items.map((m) => fromMovie(m, scope === "theaters" ? { meta: m.theatersLabel, logo: null } : {})) },
  ];
  if (!signedOut) {
    out.push({ key: "because", title: seed ? `Because you liked ${seed.title}` : "Because you liked …", tab: seed ? `Because you liked ${seed.title}` : "Because you liked …", note: "You rated it ★4.5", items: similar.map((m) => fromMovie(m, scope === "theaters" ? { meta: m.theatersLabel, logo: null } : {})) });
    out.push({ key: "friends", title: "Friends are watching", tab: "Friends", note: "Last 2 weeks", items: [...pop.items].reverse().slice(0, 10).map((m, i) => fromMovie(m, { meta: friendLine(i), logo: null })) });
  }
  return out;
}
