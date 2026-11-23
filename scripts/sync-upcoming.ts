/**
 * Run the "Coming soon" step to completion (TMDB only: no MDBList or Streaming Availability calls).
 * Usage: pnpm sync:upcoming [--force]  (--force: collect candidates again even if the last collection was recent, and re-fetch details that are fresh)
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { eq, sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { movies, syncState } from "../src/db/schema";
import { todayUS } from "../src/lib/format";
import { syncMovie, type SyncDb } from "../src/sync/run";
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
