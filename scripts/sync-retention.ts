/**
 * TMDB retention step: re-read from TMDB (or delete, when nothing needs them) the movies, shows, collections and season caches whose TMDB data is
 * older than 150 days (TMDB API Terms §1.C: no caching beyond 6 months). See src/sync/retention.ts. Resumable and safe to run any time.
 * Usage: pnpm sync:retention [--minutes=5] [--report]   (--report only counts, read-only, and exits)
 * Runs at the end of the "sync-tv" job of .github/workflows/sync.yml. With a DATABASE_URL in .env.local this works on the production database.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { retentionBacklog, runTmdbRetention, TMDB_MAX_AGE_DAYS } from "../src/sync/retention";
import { syncMovie, type SyncDb } from "../src/sync/run";
import { syncShow } from "../src/sync/tv";

async function main() {
  const parsed = Number(process.argv.find((a) => a.startsWith("--minutes="))?.split("=")[1]);
  const minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
  const db = createDb() as unknown as SyncDb;
  if (process.argv.includes("--report")) {
    console.log(`rows older than ${TMDB_MAX_AGE_DAYS} days:`, JSON.stringify(await retentionBacklog(db, new Date())));
    process.exit(0);
  }
  const s = await runTmdbRetention(db, { deadline: Date.now() + minutes * 60_000, syncMovie, syncShow });
  console.log("tmdb retention:", JSON.stringify(s));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
