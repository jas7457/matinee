/**
 * One-off: drop the old TMDB copies (title / show name / poster path / episode label) from existing notification payloads, but only where the
 * title still exists in `movies` / `shows` (so the bell's fallback to the copy isn't needed). Rows whose title is gone keep their copy.
 * Dry run by default (counts only). Usage: npx tsx --env-file=.env.local scripts/clear-notification-snapshots.ts [--apply]
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { eq, sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { notifications, type FriendReviewEntry, type FriendReviewPayload } from "../src/db/schema";

async function main() {
  const apply = process.argv.includes("--apply");
  const db = createDb();
  const out: Record<string, number> = {};

  const MOVIE_TYPES = sql`('now_streaming','now_in_theaters')`;
  const TV_TYPES = sql`('tv_new_episodes','tv_season_premiere','tv_season_announced','tv_on_your_services')`;
  const cases = [
    { name: "movie rows", types: MOVIE_TYPES, table: sql`movies`, keys: sql`'title'`, strip: sql`payload - 'title' - 'posterPath'`, has: sql`(payload ? 'title' or payload ? 'posterPath')` },
    { name: "tv rows", types: TV_TYPES, table: sql`shows`, keys: sql`'showName'`, strip: sql`payload - 'showName' - 'posterPath'`, has: sql`(payload ? 'showName' or payload ? 'posterPath')` },
  ];
  for (const c of cases) {
    const where = sql`type in ${c.types} and ${c.has} and exists (select 1 from ${c.table} t where t.tmdb_id = notifications.tmdb_id)`;
    const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(notifications).where(where);
    const [{ total }] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(notifications).where(sql`type in ${c.types} and ${c.has}`);
    out[`${c.name} with a copy`] = total;
    out[`${c.name} cleared (title row exists)`] = n;
    if (apply && n) await db.update(notifications).set({ payload: sql`${c.strip}` }).where(where);
  }

  // Friends' reviews bundles: per entry, when its movie / show exists.
  const bundles = await db.select({ id: notifications.id, payload: notifications.payload }).from(notifications).where(eq(notifications.type, "friend_review"));
  const movieIds = new Set<number>();
  const showIds = new Set<number>();
  for (const b of bundles) for (const e of (b.payload as FriendReviewPayload).entries ?? []) (e.kind === "movie" ? movieIds : showIds).add(e.tmdbId);
  const have = async (table: "movies" | "shows", ids: Set<number>) => new Set<number>(ids.size ? ((await db.execute(sql`select tmdb_id from ${sql.raw(table)} where tmdb_id = any(${[...ids]})`)) as unknown as { tmdb_id: number }[]).map((r) => r.tmdb_id) : []);
  const [m, s] = await Promise.all([have("movies", movieIds), have("shows", showIds)]);
  let entries = 0;
  let cleared = 0;
  let rows = 0;
  for (const b of bundles) {
    const list = (b.payload as FriendReviewPayload).entries ?? [];
    let changed = false;
    const next = list.map((e): FriendReviewEntry => {
      if (!("title" in e || "label" in e || "posterPath" in e)) return e;
      entries++;
      if (!(e.kind === "movie" ? m : s).has(e.tmdbId)) return e;
      cleared++;
      changed = true;
      const rest: FriendReviewEntry = { ...e };
      delete rest.title;
      delete rest.label;
      delete rest.posterPath;
      return rest;
    });
    if (changed) {
      rows++;
      if (apply) await db.update(notifications).set({ payload: { entries: next } }).where(eq(notifications.id, b.id));
    }
  }
  out["friend_review entries with a copy"] = entries;
  out["friend_review entries cleared"] = cleared;
  out["friend_review rows touched"] = rows;
  console.log(apply ? "APPLIED" : "dry run (add --apply)", JSON.stringify(out, null, 2));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
