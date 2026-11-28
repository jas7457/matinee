import "server-only";
import { and, desc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@/db/schema";
import { addDays, todayUS } from "./format";
import { pickDaily } from "./home-bg";

const { movies, shows } = schema;
type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;

export type LobbyScope = "home" | "theaters" | "tv";

/** How many of the most popular new titles the day's pick rotates through. */
const SHORTLIST = 6;

/**
 * Design lab (`?bg=lobby`): the title whose backdrop opens the page. The shortlist is the most popular (TMDB popularity) NEW titles of the page's
 * scope: At Home = arrived at home in the last 45 days, In Theaters = in theaters now, TV = a season aired in the last 60 days. The pick is
 * one of them by day (`pickDaily`: the same for everyone all day), independent of the visitor's filters, so it doesn't change while filtering.
 * Only runs for `?bg=lobby`.
 */
export async function lobbyPick(db: AnyDb, scope: LobbyScope): Promise<{ tmdbId: number; title: string; backdropPath: string } | null> {
  const today = todayUS();
  if (scope === "tv") {
    const rows = await db
      .select({ tmdbId: shows.tmdbId, title: shows.name, backdropPath: shows.backdropPath })
      .from(shows)
      .where(and(eq(shows.isListed, true), eq(shows.isAvailable, true), isNotNull(shows.backdropPath), gte(shows.latestSeasonAirDate, addDays(today, -60)), lte(shows.latestSeasonAirDate, today)))
      .orderBy(desc(sql`coalesce(${shows.tmdbPopularity}, 0)`))
      .limit(SHORTLIST);
    return pick(rows, today, scope);
  }
  const where =
    scope === "theaters"
      ? and(eq(movies.inTheaters, true), isNotNull(movies.backdropPath))
      : and(eq(movies.isListed, true), eq(movies.isAvailable, true), isNotNull(movies.backdropPath), gte(movies.homeReleaseDate, addDays(today, -45)), lte(movies.homeReleaseDate, today));
  const rows = await db
    .select({ tmdbId: movies.tmdbId, title: movies.title, backdropPath: movies.backdropPath })
    .from(movies)
    .where(where)
    .orderBy(desc(sql`coalesce(${movies.tmdbPopularity}, 0)`))
    .limit(SHORTLIST);
  return pick(rows, today, scope);
}

function pick(rows: { tmdbId: number; title: string; backdropPath: string | null }[], day: string, scope: LobbyScope) {
  const withArt = rows.filter((r): r is { tmdbId: number; title: string; backdropPath: string } => !!r.backdropPath);
  return pickDaily(withArt, day, scope);
}
