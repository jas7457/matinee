import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { parseFilters } from "./movie-filters";
import { usDay } from "./format";
import { countMovies, queryMovieIds, queryMovies } from "./movies-query";
import { parseShowFilters } from "./show-filters";
import { countShows, queryShowIds, queryShows } from "./shows-query";
import type { SavedView } from "./saved-views";
import { sinceDay, type SummaryNames } from "./smart-list";
import { TtlCache } from "./ttl-cache";
import { resolveViewParams } from "./view-params";

/** Smart lists need the data layer: how many titles match, how many are new, which ones (first N), and names for the summaries. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** `n` = titles matching now; `fresh` = of those, arrived after the last look (null for Coming soon lists: nothing "arrives"). */
export type ViewStat = { n: number; fresh: number | null };

/**
 * What a list's counts and covers cost is paid once per list and day, not once per render: results are kept in memory (per server instance)
 * for a few minutes, keyed by the user, the list's id, its filters, its last look, my saved services and the US day (counts like "this year"
 * and "Coming soon" roll over at midnight). Saving, editing or looking at a list changes its key, so those are never stale; a title that
 * arrives meanwhile (the sync runs a few times a day) shows after the TTL. The Library page, the filter bar's pinned pills and the menu share it.
 */
const STAT_TTL_MS = 5 * 60_000;
const statCache = new TtlCache<ViewStat>(2000, STAT_TTL_MS);
const postersCache = new TtlCache<(string | null)[]>(1000, STAT_TTL_MS);
const cacheKey = (userId: string, v: SavedView, mineServices: string, withSeen: boolean, now: Date) =>
  [userId, v.id, v.scope, withSeen ? v.seenAt : "", JSON.stringify(v.params), v.params.services === "mine" ? mineServices : "", usDay(now)].join("|");
/** Forget what is kept (tests). */
export const clearSmartListCaches = () => {
  statCache.clear();
  postersCache.clear();
};

/** The params the queries run on: `services=mine` swapped for my saved services (comma list, "" = none saved). */
const queryParams = (v: SavedView, mineServices: string) => resolveViewParams(v.params, mineServices);

export async function viewStat(db: Db, userId: string, v: SavedView, mineServices: string): Promise<ViewStat> {
  const params = queryParams(v, mineServices);
  const since = sinceDay(v.seenAt);
  if (v.scope === "tv") {
    const f = parseShowFilters(params);
    const soon = f.when === "soon";
    const scope = soon ? "soon" : "now";
    const [n, fresh] = await Promise.all([countShows(db, f, scope, userId), soon ? Promise.resolve(null) : countShows(db, f, scope, userId, since)]);
    return { n, fresh };
  }
  const f = parseFilters(params, v.scope);
  const soon = f.when === "soon";
  const [n, fresh] = await Promise.all([countMovies(db, f, v.scope, userId), soon ? Promise.resolve(null) : countMovies(db, f, v.scope, userId, since)]);
  return { n, fresh };
}

/** `viewStat`, kept for a few minutes (see above). */
export function cachedViewStat(db: Db, userId: string, v: SavedView, mineServices: string, now = new Date()): Promise<ViewStat> {
  return statCache.getOrLoad(cacheKey(userId, v, mineServices, true, now), () => viewStat(db, userId, v, mineServices));
}

/** Stats for several lists of one user, a few queries at a time (never a burst of 60). Kept for a few minutes. */
export async function viewStats(db: Db, userId: string, views: SavedView[], mineServices: string, concurrency = 4): Promise<Record<string, ViewStat>> {
  const out: Record<string, ViewStat> = {};
  for (let i = 0; i < views.length; i += concurrency) {
    await Promise.all(
      views.slice(i, i + concurrency).map(async (v) => {
        try {
          out[v.id] = await cachedViewStat(db, userId, v, mineServices);
        } catch {
          // One failing count leaves that row without a number.
        }
      }),
    );
  }
  return out;
}

/** The first `limit` (≤ 100) titles of a list, in the list's own sort: what "Make a list from these…" snapshots. Ids only: no cards. */
export async function viewTitleIds(db: Db, userId: string, v: SavedView, mineServices: string, limit = 100): Promise<{ mediaType: "movie" | "tv"; ids: number[] }> {
  const params = queryParams(v, mineServices);
  if (v.scope === "tv") {
    const f = parseShowFilters(params);
    return { mediaType: "tv", ids: await queryShowIds(db, f, f.when === "soon" ? "soon" : "now", { limit, userId }) };
  }
  const f = parseFilters(params, v.scope);
  return { mediaType: "movie", ids: await queryMovieIds(db, f, { limit, scope: v.scope, userId }) };
}

/** Genre and service names for `summarizeView` (movie and TV genres have separate id spaces). */
export async function loadSummaryNames(db: Db): Promise<{ movie: SummaryNames; tv: SummaryNames }> {
  const [g, tg, sv] = await Promise.all([db.select().from(schema.genres), db.select().from(schema.tvGenres), db.select({ key: schema.services.key, name: schema.services.name }).from(schema.services)]);
  const svc = new Map(sv.map((s) => [s.key, s.name]));
  const mk = (rows: { id: number; name: string }[]): SummaryNames => {
    const m = new Map(rows.map((r) => [r.id, r.name]));
    return { genreName: (id) => m.get(id), serviceName: (k) => svc.get(k) };
  };
  return { movie: mk(g), tv: mk(tg) };
}

export const namesFor = (names: { movie: SummaryNames; tv: SummaryNames }, scope: SavedView["scope"]): SummaryNames => (scope === "tv" ? names.tv : names.movie);

/** What a Library row shows for one list: its counts and the posters of its first matches. */
export type ViewPreview = ViewStat & { posters: (string | null)[] };

/** The posters of a list's first four matches (in its own sort). */
async function viewPosters(db: Db, userId: string, v: SavedView, mineServices: string): Promise<(string | null)[]> {
  const params = queryParams(v, mineServices);
  if (v.scope === "tv") {
    const f = parseShowFilters(params);
    return (await queryShows(db, f, f.when === "soon" ? "soon" : "now", 1, { limit: 4, userId })).items.map((s) => s.posterPath);
  }
  const f = parseFilters(params, v.scope);
  return (await queryMovies(db, f, { limit: 4, scope: v.scope, userId })).items.map((m) => m.posterPath);
}

export async function viewPreview(db: Db, userId: string, v: SavedView, mineServices: string, now = new Date()): Promise<ViewPreview> {
  // The counts are shared with the menu and the pills; the covers don't depend on the last look.
  const [s, p] = await Promise.all([cachedViewStat(db, userId, v, mineServices, now), postersCache.getOrLoad(cacheKey(userId, v, mineServices, false, now), () => viewPosters(db, userId, v, mineServices))]);
  return { ...s, posters: p };
}

/** `viewPreview` for several lists, a few at a time; a list whose query fails just has no numbers. */
export async function viewPreviews(db: Db, userId: string, views: SavedView[], mineServices: string, concurrency = 3): Promise<Record<string, ViewPreview>> {
  const out: Record<string, ViewPreview> = {};
  for (let i = 0; i < views.length; i += concurrency) {
    await Promise.all(
      views.slice(i, i + concurrency).map(async (v) => {
        try {
          out[v.id] = await viewPreview(db, userId, v, mineServices);
        } catch {
          /* leave it out */
        }
      }),
    );
  }
  return out;
}
