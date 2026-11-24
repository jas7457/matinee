/**
 * Read `belongs_to_collection` for movies we haven't checked yet, then fetch the collections themselves.
 * Usage: pnpm backfill:collections [--tiers=shelved,upcoming,recent,listed] [--limit=20000] [--no-collections]
 * Order: movies on someone's shelf, upcoming / in theaters, first US release 2024+, then the rest of the listed ones.
 * One plain TMDB /movie/{id} per movie (throttled, ~20/s), one /collection/{id} per collection. Safe to re-run: movies already
 * checked (`collection_checked_at`) are skipped, and collections stored in the last week aren't fetched again.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { backfillCollectionIds, dueCollections, refreshCollections, uncheckedMovies } from "../src/sync/collections";
import type { SyncDb } from "../src/sync/run";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const db = createDb() as unknown as SyncDb;
  const tiers = (arg("tiers")?.split(",") ?? ["shelved", "upcoming", "recent", "listed"]) as ("shelved" | "upcoming" | "recent" | "listed")[];
  const limit = Number(arg("limit") ?? 20000);
  const ids = await uncheckedMovies(db, limit, tiers);
  console.log(`${ids.length} movies to check (${tiers.join(", ")})`);
  let done = 0;
  let inSeries = 0;
  let failed = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const r = await backfillCollectionIds(db, ids.slice(i, i + 200));
    done += r.checked;
    inSeries += r.inSeries;
    failed += r.failed;
    console.log(`  ${done}/${ids.length} checked, ${inSeries} in a series, ${failed} failed`);
  }
  if (!process.argv.includes("--no-collections")) {
    console.log(`${(await dueCollections(db, new Date(), 100000)).length} collections to fetch`);
    let fetched = 0;
    let bad = 0;
    for (;;) {
      const r = await refreshCollections(db, Date.now() + 10 * 60_000);
      fetched += r.refreshed;
      bad += r.failed;
      console.log(`  ${fetched} collections fetched, ${bad} failed`);
      if (!r.refreshed) break; // nothing due any more (failed ones stay due and are retried by the next sync)
    }
  }
  console.log(`Done: ${done} movies checked, ${inSeries} belong to a series, ${failed} failed.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
