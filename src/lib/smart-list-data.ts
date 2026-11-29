import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { parseFilters } from "./movie-filters";
import { countMovies, queryMovies } from "./movies-query";
import { parseShowFilters } from "./show-filters";
import { countShows, queryShows } from "./shows-query";
import type { SavedView } from "./saved-views";
import { sinceDay, type SummaryNames } from "./smart-list";
import { resolveViewParams } from "./view-params";

/** Smart lists need the data layer: how many titles match, how many are new, which ones (first N), and names for the summaries. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** `n` = titles matching now; `fresh` = of those, arrived after the last look (null for Coming soon lists: nothing "arrives"). */
export type ViewStat = { n: number; fresh: number | null };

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

/** Stats for several lists of one user, a few queries at a time (never a burst of 60). */
export async function viewStats(db: Db, userId: string, views: SavedView[], mineServices: string, concurrency = 4): Promise<Record<string, ViewStat>> {
  const out: Record<string, ViewStat> = {};
  for (let i = 0; i < views.length; i += concurrency) {
    await Promise.all(
      views.slice(i, i + concurrency).map(async (v) => {
        try {
          out[v.id] = await viewStat(db, userId, v, mineServices);
        } catch {
          // One failing count leaves that row without a number.
        }
      }),
    );
  }
  return out;
}

/** The first `limit` (≤ 100) titles of a list, in the list's own sort: what "Make a list from these…" snapshots. */
export async function viewTitleIds(db: Db, userId: string, v: SavedView, mineServices: string, limit = 100): Promise<{ mediaType: "movie" | "tv"; ids: number[] }> {
  const params = queryParams(v, mineServices);
  if (v.scope === "tv") {
    const f = parseShowFilters(params);
    const page = await queryShows(db, f, f.when === "soon" ? "soon" : "now", 1, { limit, userId });
    return { mediaType: "tv", ids: page.items.map((s) => s.tmdbId) };
  }
  const f = parseFilters(params, v.scope);
  const page = await queryMovies(db, f, { limit, scope: v.scope, userId });
  return { mediaType: "movie", ids: page.items.map((m) => m.tmdbId) };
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

export async function viewPreview(db: Db, userId: string, v: SavedView, mineServices: string): Promise<ViewPreview> {
  const params = queryParams(v, mineServices);
  const stat = viewStat(db, userId, v, mineServices);
  const posters =
    v.scope === "tv"
      ? (() => {
          const f = parseShowFilters(params);
          return queryShows(db, f, f.when === "soon" ? "soon" : "now", 1, { limit: 4, userId }).then((p) => p.items.map((s) => s.posterPath));
        })()
      : (() => {
          const f = parseFilters(params, v.scope);
          return queryMovies(db, f, { limit: 4, scope: v.scope, userId }).then((p) => p.items.map((m) => m.posterPath));
        })();
  const [s, p] = await Promise.all([stat, posters]);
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
