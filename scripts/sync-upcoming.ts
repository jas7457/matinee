/**
 * Run the "Coming soon" step to completion (TMDB only for the dates; no Streaming Availability calls).
 * Usage: pnpm sync:upcoming [--force] [--ratings]
 *   --force:   collect candidates again even if the last collection was recent, and re-fetch details that are fresh
 *   --ratings: then fetch MDBList scores for the upcoming movies that are due (batched 100 per call, counts against the daily cap)
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { eq, sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { movies, syncState } from "../src/db/schema";
import { todayUS } from "../src/lib/format";
import { runRatings, syncMovie, type SyncDb } from "../src/sync/run";
import { runUpcomingSync } from "../src/sync/upcoming";

async function main() {
  const db = createDb() as unknown as SyncDb;
  const t0 = Date.now();
  if (process.argv.includes("--force")) await db.delete(syncState).where(eq(syncState.key, "upcoming"));
  for (let i = 1; i <= 100; i++) {
    const s = await runUpcomingSync(db, syncMovie, { deadline: Date.now() + 5 * 60_000, refetch: process.argv.includes("--force") });
    console.log(`upcoming run ${i}:`, JSON.stringify(s));
    if (s.done) break;
  }
  const today = todayUS();
  if (process.argv.includes("--ratings")) {
    const r = await runRatings(db, Date.now() + 5 * 60_000, { upcomingOnly: true });
    console.log(`ratings: ${r.fetched} upcoming movies rated, ${r.calls} MDBList calls, more due: ${r.moreDue}`);
  }
  const [c] = await db
    .select({
      theatrical: sql<number>`count(*) filter (where ${movies.upcomingTheatricalDate} > ${today})::int`,
      home: sql<number>`count(*) filter (where ${movies.upcomingHomeDate} > ${today})::int`,
      withService: sql<number>`count(*) filter (where ${movies.upcomingHomeDate} > ${today} and ${movies.upcomingHomeService} is not null)::int`,
    })
    .from(movies);
  console.log(`upcoming: ${c.theatrical} theatrical, ${c.home} at home (${c.withService} on a known service); ${Math.round((Date.now() - t0) / 1000)}s`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
