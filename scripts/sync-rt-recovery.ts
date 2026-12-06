/**
 * Run the Tomatometer recovery now (movies, then shows) instead of waiting for the daily sync, and print before / after counts.
 * Respects the same daily allowances as the sync (SYNC_CONFIG.rtRecovery, counted in `mdblist_usage`). Usage: pnpm sync:rt-recovery [--max-calls=N] [--movies-only|--shows-only]
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { mdbState } from "../src/lib/mdblist";
import { runRatings, type SyncDb } from "../src/sync/run";
import { runShowRatings } from "../src/sync/tv";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];

async function counts(db: SyncDb) {
  const q = async (text: string) => {
    const res = (await (db as unknown as { execute: (q: unknown) => Promise<unknown> }).execute(sql.raw(text))) as Record<string, string>[] | { rows: Record<string, string>[] };
    return (Array.isArray(res) ? res : res.rows)[0] ?? {}; // postgres-js returns the rows, PGlite { rows }
  };
  return {
    movies: await q(`select count(*) filter (where r.rt_critic is null and r.fetched_at < '2026-11-30') blank_before, count(*) filter (where r.rt_critic is not null) with_rt
      from movies m join ratings r on r.movie_id = m.tmdb_id where m.is_listed`),
    top200Movies: await q(`select count(*) filter (where rt_critic is not null) with_rt, count(*) n from (select r.rt_critic from movies m join ratings r on r.movie_id = m.tmdb_id where m.is_listed order by r.imdb_votes desc nulls last limit 200) t`),
    shows: await q(`select count(*) filter (where r.rt_critic is null and r.fetched_at < '2026-11-30') blank_before, count(*) filter (where r.rt_critic is not null) with_rt
      from shows s join show_ratings r on r.show_id = s.tmdb_id where s.is_listed`),
    top200Shows: await q(`select count(*) filter (where rt_critic is not null) with_rt, count(*) n from (select r.rt_critic from shows s join show_ratings r on r.show_id = s.tmdb_id where s.is_listed order by r.imdb_votes desc nulls last limit 200) t`),
  };
}

async function main() {
  const db = createDb() as unknown as SyncDb;
  const only = process.argv.includes("--movies-only") ? "movies" : process.argv.includes("--shows-only") ? "shows" : null;
  console.log("before:", JSON.stringify(await counts(db)));
  const deadline = Date.now() + 10 * 60_000;
  if (only !== "shows") console.log("movies:", JSON.stringify(await runRatings(db, deadline, { rtRecovery: true })));
  if (only !== "movies") console.log("shows:", JSON.stringify(await runShowRatings(db, deadline, { rtRecovery: true })));
  console.log("after:", JSON.stringify(await counts(db)));
  console.log("requests this run:", mdbState.requests, "remaining (daily, per MDBList):", mdbState.remaining);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
