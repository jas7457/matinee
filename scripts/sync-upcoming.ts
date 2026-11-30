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
import { REFERENCE_COUNTRY, parseCountry } from "../src/lib/countries";
/** `--country=CA`: another country's step (default: the reference country). */
const country = parseCountry(process.argv.find((a) => a.startsWith("--country="))?.split("=")[1]) ?? REFERENCE_COUNTRY;

import { movies, syncState } from "../src/db/schema";
import { soonCond } from "../src/lib/soon-sql";
import { runRatings, syncMovie, type SyncDb } from "../src/sync/run";
import { runUpcomingSync } from "../src/sync/upcoming";

async function main() {
  const db = createDb() as unknown as SyncDb;
  const t0 = Date.now();
  if (process.argv.includes("--force")) await db.delete(syncState).where(eq(syncState.key, country === REFERENCE_COUNTRY ? "upcoming" : `upcoming:${country}`));
  for (let i = 1; i <= 100; i++) {
    const s = await runUpcomingSync(db, syncMovie, { deadline: Date.now() + 5 * 60_000, refetch: process.argv.includes("--force"), country });
    console.log(`upcoming run ${i}:`, JSON.stringify(s));
    if (s.done) break;
  }
  if (process.argv.includes("--ratings")) {
    const r = await runRatings(db, Date.now() + 5 * 60_000, { upcomingOnly: true });
    console.log(`ratings: ${r.fetched} upcoming movies rated, ${r.calls} MDBList calls, more due: ${r.moreDue}`);
  }
  const [c] = await db
    .select({
      theatrical: sql<number>`count(*) filter (where ${soonCond("theaters")})::int`,
      home: sql<number>`count(*) filter (where ${soonCond("home")})::int`,
      withService: sql<number>`count(*) filter (where ${soonCond("home")} and ${movies.upcomingHomeService} is not null)::int`,
    })
    .from(movies);
  console.log(`upcoming (incl. out today / grace period): ${c.theatrical} theatrical, ${c.home} at home (${c.withService} on a known service); ${Math.round((Date.now() - t0) / 1000)}s`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
