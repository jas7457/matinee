import "server-only";
import { cacheLife } from "next/cache";
import { and, desc, eq, inArray, isNotNull, notExists, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { uniqueServices } from "@/components/movie-card";
import { scoreSpecs } from "@/components/scores";
import { MIN_TITLES, SECTION_LIMIT, type SectionData, type SectionItem, type SectionKey } from "./home-sections";
import type { MovieFilters, Scope } from "./movie-filters";
import type { CountryCode } from "./countries";
import { queryMovies, similarMovieIds, type MovieItem, type Thresholds } from "./movies-query";
import type { ShowFilters } from "./show-filters";
import { queryShows, similarShowIds, type ShowItem } from "./shows-query";
import { getTmdbRelatedIdsStrict, TMDB_TIMEOUT_MS } from "./tmdb-similar";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userTitles: ut, friendships: fs, user, userSettings, userMutes, movies, shows } = schema;

/**
 * The rows of the home carousel (backlog #2), for ONE page: scope home | theaters (movies) or tv (shows), the page's own effective
 * filters (genre, language, length, services, scores … all apply: every row is "the list's titles, picked differently") and the viewer.
 *
 * - **Trending this week**: TMDB weekly trending (one cached call per media type, a few hours) ∩ the page's list.
 * - **Popular on your services**: the page's list, most popular first (TMDB popularity), so it follows the services you picked.
 * - **Because you liked X**: your latest 4★+ title (up to three tried) → the "More like this" logic → ∩ the page's list, minus what you've watched.
 * - **Friends are watching**: friends' watching / watched / rated of the last 14 days (shelves visible to friends, muted friends left out) ∩ the page's list.
 *
 * Signed in: every query leaves out the user's **Not interested** titles (`userId` → `notInterestedCond` inside queryMovies / queryShows /
 * getSimilar*; the TMDB trending ids go through the same list query). A section with fewer than MIN_TITLES titles is dropped. A failing
 * section (TMDB down) is dropped on its own; the rest still render. No MDBList / Streaming Availability calls.
 */

/**
 * TMDB's weekly trending ids (best first; two pages = 40). THROWS when either page fails (timeout, network, non-2xx, bad JSON), so the
 * `use cache` wrapper below never remembers a failure (and never a half list). `fetchFn` is for tests.
 */
export async function fetchTrendingIds(media: "movie" | "tv", token: string, fetchFn: typeof fetch = fetch): Promise<number[]> {
  const pages = await Promise.all(
    [1, 2].map(async (p) => {
      const res = await fetchFn(`https://api.themoviedb.org/3/trending/${media}/week?language=en-US&page=${p}`, {
        headers: { Authorization: `Bearer ${token}`, accept: "application/json" },
        signal: AbortSignal.timeout(TMDB_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`TMDB trending ${media} page ${p}: ${res.status}`);
      return ((await res.json()) as { results?: { id: number }[] }).results?.map((r) => r.id) ?? [];
    }),
  );
  return [...new Set(pages.flat())];
}

/** Cached for hours; a thrown error is not cached. No token = empty. */
async function cachedTrendingIds(media: "movie" | "tv"): Promise<number[]> {
  "use cache";
  cacheLife("hours");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) return [];
  return fetchTrendingIds(media, token);
}

/** TMDB's weekly trending ids, cached for hours. Empty on any failure (the section just doesn't show; the failure is retried on the next request). */
export async function tmdbTrendingIds(media: "movie" | "tv"): Promise<number[]> {
  try {
    return await cachedTrendingIds(media);
  } catch {
    return [];
  }
}

type Scored = Pick<MovieItem, "tomatometer" | "popcornmeter" | "imdb">;
type Where = Pick<MovieItem, "where">;

/** The best score that counts (Tomatometer, else IMDb, else Popcornmeter; faded ones are skipped). */
export function bestScore(m: Scored): SectionItem["score"] {
  const specs = scoreSpecs(m).filter((s) => !s.faded);
  const s = specs.find((x) => x.key === "tomatometer") ?? specs.find((x) => x.key === "imdb") ?? specs[0];
  return s ? { key: s.key, text: s.text, value: s.value } : null;
}

function serviceMeta(m: Where, fallback: string): Pick<SectionItem, "meta" | "logo"> {
  const svcs = uniqueServices(m);
  if (!svcs.length) return { meta: fallback };
  return { meta: svcs.length > 1 ? `${svcs[0].name} +${svcs.length - 1}` : svcs[0].name, logo: { name: svcs[0].name, path: svcs[0].logoPath } };
}

const fromMovie = (m: MovieItem, extra: Partial<SectionItem> = {}): SectionItem => ({ key: `m${m.tmdbId}`, media: "movie", id: m.tmdbId, title: m.title, posterPath: m.posterPath, year: (m.usTheatricalDate ?? m.homeReleaseDate)?.slice(0, 4) ?? null, score: bestScore(m), ...serviceMeta(m, m.genres[0] ?? "Movie"), ...extra });
const fromShow = (s: ShowItem, extra: Partial<SectionItem> = {}): SectionItem => ({ key: `t${s.tmdbId}`, media: "tv", id: s.tmdbId, title: s.name, posterPath: s.posterPath, year: (s.firstAirDate ?? s.years)?.slice(0, 4) ?? null, score: bestScore(s), ...serviceMeta(s, s.genres[0] ?? "Show"), ...extra });

/** `items` in the order of `ids` (ids not in `items` are skipped). */
export function inOrder<T>(items: T[], ids: number[], idOf: (t: T) => number): T[] {
  const at = new Map(ids.map((id, i) => [id, i]));
  return items.filter((t) => at.has(idOf(t))).sort((a, b) => at.get(idOf(a))! - at.get(idOf(b))!);
}

/* ───────── friends ───────── */

export const FRIENDS_DAYS = 14;

export type FriendPick = { tmdbId: number; line: string };

/** "Sarah ★4.5", "Sarah is watching", "Sarah watched it", "Sarah + 2 friends". */
export function friendLine(names: string[], one: { rating: number | null; status: string }, hideRatings = false): string {
  if (names.length === 1) {
    const first = names[0];
    if (one.rating !== null && !hideRatings) return `${first} ★${one.rating / 4}`;
    return one.status === "watching" ? `${first} is watching` : `${first} watched it`;
  }
  return `${names[0]} + ${names.length - 1} friend${names.length === 2 ? "" : "s"}`;
}

/**
 * Titles (one media type) my friends watched, are watching or rated in the last two weeks: only friends whose shelves are visible to friends
 * or everyone, never a friend I muted (blocking removes the friendship), never a title I have on Watching / Watched / Stopped myself.
 * Most friends first, then the latest. Returns ids with the line to show under the poster (first names only).
 */
export async function getFriendsPicks(db: Db, me: string, media: "movie" | "tv", now = new Date(), limit = 40, opts: { hideRatings?: boolean } = {}): Promise<FriendPick[]> {
  const hide = opts.hideRatings === true;
  const since = new Date(now.getTime() - FRIENDS_DAYS * 86_400_000).toISOString();
  // Spoiler-free: only shelf moves count (a friend who merely rated something isn't "watching" it for this row), and no star is printed.
  const happened = hide ? sql`${ut.statusChangedAt}` : sql`greatest(${ut.statusChangedAt}, ${ut.ratedAt})`;
  // The friend ids first (two index lookups, one per direction), then only their shelf rows: no OR-join between user_titles and friendships.
  const friendIds = sql`select ${fs.addresseeId} from ${fs} where ${fs.requesterId} = ${me} and ${fs.status} = 'accepted' union select ${fs.requesterId} from ${fs} where ${fs.addresseeId} = ${me} and ${fs.status} = 'accepted'`;
  const rows = await db
    .select({ userId: ut.userId, tmdbId: ut.tmdbId, status: ut.status, rating: ut.rating, name: user.name, at: sql<Date>`${happened}` })
    .from(ut)
    .innerJoin(user, eq(user.id, ut.userId))
    .innerJoin(userSettings, eq(userSettings.userId, ut.userId))
    .where(
      and(
        sql`${ut.userId} in (${friendIds})`,
        eq(ut.mediaType, media),
        inArray(ut.status, ["watching", "watched"]),
        sql`${userSettings.shelvesVisibility} in ('friends','public')`,
        isNotNull(userSettings.handle),
        notExists(db.select({ x: sql`1` }).from(userMutes).where(and(eq(userMutes.userId, me), eq(userMutes.mutedUserId, ut.userId)))),
        // Blocking deletes the friendship, but a block in either direction hides the person here too (defence in depth).
        sql`not exists (select 1 from user_blocks b where (b.blocker_id = ${me} and b.blocked_id = ${ut.userId}) or (b.blocker_id = ${ut.userId} and b.blocked_id = ${me}))`,
        sql`${happened} >= ${since}::timestamptz`,
        sql`not exists (select 1 from user_titles m where m.user_id = ${me} and m.media_type = ${media} and m.tmdb_id = ${ut.tmdbId} and m.status in ('watching','watched','stopped'))`,
      ),
    )
    .orderBy(desc(happened), ut.userId)
    .limit(600);
  const byTitle = new Map<number, { names: string[]; users: Set<string>; latest: number; first: (typeof rows)[number] }>();
  for (const r of rows) {
    const e = byTitle.get(r.tmdbId) ?? { names: [], users: new Set<string>(), latest: 0, first: r };
    if (!e.users.has(r.userId)) {
      e.users.add(r.userId);
      e.names.push(firstName(r.name));
    }
    e.latest = Math.max(e.latest, new Date(r.at).getTime());
    byTitle.set(r.tmdbId, e);
  }
  return [...byTitle.entries()]
    .sort((a, b) => b[1].users.size - a[1].users.size || b[1].latest - a[1].latest)
    .slice(0, limit)
    .map(([tmdbId, e]) => ({ tmdbId, line: friendLine(e.names, { rating: e.first.rating, status: e.first.status }, hide) }));
}

const firstName = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 20) || "A friend";

/* ───────── "because you liked" seeds ───────── */

export type Seed = { tmdbId: number; title: string; language: string | null };

/** My latest 4★+ titles of one media type (the seeds, newest rating first), at most `n`. */
export async function getSeeds(db: Db, me: string, media: "movie" | "tv", n = 3): Promise<Seed[]> {
  const rows =
    media === "tv"
      ? await db
          .select({ tmdbId: ut.tmdbId, title: shows.name, language: shows.originalLanguage })
          .from(ut)
          .innerJoin(shows, eq(shows.tmdbId, ut.tmdbId))
          .where(and(eq(ut.userId, me), eq(ut.mediaType, "tv"), sql`${ut.rating} >= 16`))
          .orderBy(desc(ut.ratedAt))
          .limit(n)
      : await db
          .select({ tmdbId: ut.tmdbId, title: movies.title, language: movies.originalLanguage })
          .from(ut)
          .innerJoin(movies, eq(movies.tmdbId, ut.tmdbId))
          .where(and(eq(ut.userId, me), eq(ut.mediaType, "movie"), sql`${ut.rating} >= 16`))
          .orderBy(desc(ut.ratedAt))
          .limit(n);
  return rows;
}

/**
 * Ids "like" one seed (best first, at most 60), through the "More like this" logic but without loading the titles. Not per user (no Not
 * interested here: that is `filterTo`'s job), so it can be cached by seed + media + thresholds. Throws when TMDB failed (so a failure isn't cached).
 */
export async function seedSimilarIds(db: Db, media: "movie" | "tv", seed: Seed, t: Thresholds, country: CountryCode): Promise<number[]> {
  if (media === "tv") return similarShowIds(db, seed.tmdbId, t, country, 60);
  const genreIds = (await db.select({ id: schema.movieGenres.genreId }).from(schema.movieGenres).where(eq(schema.movieGenres.movieId, seed.tmdbId))).map((g) => g.id);
  const related = await getTmdbRelatedIdsStrict(seed.tmdbId);
  return similarMovieIds(db, { tmdbId: seed.tmdbId, originalLanguage: seed.language, genreIds }, related, t, country, 60);
}

/** Titles on my Watching / Watched / Stopped shelves (not worth recommending again). */
async function engaged(db: Db, me: string, media: "movie" | "tv"): Promise<Set<number>> {
  const rows = await db.select({ id: ut.tmdbId }).from(ut).where(and(eq(ut.userId, me), eq(ut.mediaType, media), inArray(ut.status, ["watching", "watched", "stopped"])));
  return new Set(rows.map((r) => r.id));
}

/* ───────── the loader ───────── */

type Section = SectionData | null;
const keep = (s: Section): s is SectionData => !!s && s.items.length >= MIN_TITLES;
const safe = async (p: Promise<Section>): Promise<Section> => p.catch((e) => (console.error("home section failed:", e instanceof Error ? e.message : e), null));

/** Injected for the page (cached lookups); the default hits the database directly. */
type Deps = { similarIds?: (media: "movie" | "tv", seed: Seed, t: Thresholds, country: CountryCode) => Promise<number[]> };

const FILTER_CAP = 100;
const thresholdsOf = (f: Thresholds): Thresholds => ({ minCritics: f.minCritics, minAudience: f.minAudience, minVotes: f.minVotes, hideRatings: f.hideRatings === true });

/** `country`: whose availability the sections show (part of the cache key of the cached loaders). */
export type Page = { scope: Scope; filters: MovieFilters; country: CountryCode } | { scope: "tv"; filters: ShowFilters; country: CountryCode };

/**
 * The sections to draw, in tab order (trending, popular, because, friends), each already filtered by the page and cut to SECTION_LIMIT.
 * `wanted` = what the viewer switched on (personal ones are only asked for when signed in). `userId` = the session user or null.
 */
export async function loadSections(db: Db, page: Page, wanted: SectionKey[], userId: string | null, now = new Date(), deps: Deps = {}): Promise<SectionData[]> {
  if (page.filters.when === "soon") return []; // never on Coming soon
  const tv = page.scope === "tv";
  const media = tv ? "tv" : "movie";
  const want = (k: SectionKey) => wanted.includes(k) && (userId !== null || (k !== "because" && k !== "friends"));

  /** The page's list (restricted to `ids` and/or most popular first) as section items. */
  const fetchItems = async (opts: { ids?: number[]; popular?: boolean; limit: number }): Promise<{ id: number; item: (extra?: Partial<SectionItem>) => SectionItem }[]> => {
    if (page.scope === "tv") {
      const f: ShowFilters = opts.popular ? { ...page.filters, sort: "popular" } : page.filters;
      const r = await queryShows(db, f, "now", 1, { country: page.country, limit: opts.limit, userId, ids: opts.ids });
      return r.items.map((s) => ({ id: s.tmdbId, item: (extra) => fromShow(s, extra) }));
    }
    const f: MovieFilters = opts.popular ? { ...page.filters, sort: "popular" } : page.filters;
    const r = await queryMovies(db, f, { country: page.country, scope: page.scope, limit: opts.limit, userId, ids: opts.ids });
    const theaters = page.scope === "theaters";
    return r.items.map((m) => ({ id: m.tmdbId, item: (extra) => fromMovie(m, theaters ? { meta: m.theatersLabel, logo: null, ...extra } : extra) }));
  };
  const filterTo = async (ids: number[], extra?: (id: number, i: number) => Partial<SectionItem>) => {
    // Truncate to the section's own best 100 BEFORE the query (the query's limit cuts by the page's sort, not by the section's order).
    const head = ids.slice(0, FILTER_CAP);
    if (!head.length) return [];
    const got = await fetchItems({ ids: head, limit: head.length });
    return inOrder(got, head, (g) => g.id)
      .slice(0, SECTION_LIMIT)
      .map((g, i) => g.item(extra?.(g.id, i)));
  };

  const trending = async (): Promise<Section> => {
    const ids = await tmdbTrendingIds(media);
    const items = await filterTo(ids, (_id, i) => ({ rank: i + 1 }));
    return { key: "trending", tab: "Trending this week", items };
  };

  const popular = async (): Promise<Section> => {
    const got = await fetchItems({ popular: true, limit: SECTION_LIMIT });
    const services = page.filters.services.length > 0;
    return { key: "popular", tab: page.scope === "theaters" ? "Popular in theaters" : services ? "Popular on your services" : "Popular right now", items: got.map((g) => g.item()) };
  };

  const because = async (): Promise<Section> => {
    if (!userId) return null;
    const [seeds, seen] = await Promise.all([getSeeds(db, userId, media), engaged(db, userId, media)]);
    if (!seeds.length) return null;
    // Ids only (no movie loading), all seeds at once (each is a small, cached lookup); then the first seed with enough titles on this page wins.
    // Not interested is applied by `filterTo` (the per-user part stays out of the cache).
    const similar = deps.similarIds ?? ((m: "movie" | "tv", seed: Seed, t: Thresholds, c: CountryCode) => seedSimilarIds(db, m, seed, t, c));
    const lists = await Promise.all(seeds.map((seed) => similar(media, seed, thresholdsOf(page.filters), page.country).catch(() => [] as number[])));
    for (const [i, seed] of seeds.entries()) {
      const items = await filterTo(lists[i].filter((id) => !seen.has(id)));
      if (items.length >= MIN_TITLES) return { key: "because", tab: `Because you liked ${seed.title}`, items };
    }
    return null;
  };

  const friends = async (): Promise<Section> => {
    if (!userId) return null;
    const picks = await getFriendsPicks(db, userId, media, now, 40, { hideRatings: page.filters.hideRatings });
    const line = new Map(picks.map((p) => [p.tmdbId, p.line]));
    const items = await filterTo(
      picks.map((p) => p.tmdbId),
      (id) => ({ meta: line.get(id) ?? "", logo: null }),
    );
    return { key: "friends", tab: "Friends are watching", items };
  };

  const jobs: Promise<Section>[] = [];
  if (want("trending")) jobs.push(safe(trending()));
  if (want("popular")) jobs.push(safe(popular()));
  if (want("because")) jobs.push(safe(because()));
  if (want("friends")) jobs.push(safe(friends()));
  return (await Promise.all(jobs)).filter(keep);
}
