/**
 * Run the "In theaters" step to completion, then fetch ratings for the in-theater movies that need them (MDBList, 100 per
 * call, counted in sync_state "mdblist_usage"). Usage: pnpm sync:theaters [--force]  (--force: collect candidates again even if the
 * last collection was recent)
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { REFERENCE_COUNTRY, parseCountry } from "../src/lib/countries";
/** `--country=CA`: another country's step (default: the reference country). */
const country = parseCountry(process.argv.find((a) => a.startsWith("--country="))?.split("=")[1]) ?? REFERENCE_COUNTRY;

import { mdbState } from "../src/lib/mdblist";
import { runRatings, syncMovie, type SyncDb } from "../src/sync/run";
import { runTheatersSync } from "../src/sync/theaters";
import { movies, syncState } from "../src/db/schema";
import { eq, sql } from "drizzle-orm";

async function main() {
  const db = createDb() as unknown as SyncDb;
  const t0 = Date.now();
  if (process.argv.includes("--force")) await db.delete(syncState).where(eq(syncState.key, country === REFERENCE_COUNTRY ? "theaters" : `theaters:${country}`));
  for (let i = 1; i <= 100; i++) {
    const s = await runTheatersSync(db, syncMovie, { deadline: Date.now() + 5 * 60_000, country });
    console.log(`theaters run ${i}:`, JSON.stringify(s));
    if (s.done) break;
  }
  const before = mdbState.requests;
  const r = await runRatings(db, Date.now() + 5 * 60_000, { theatersOnly: true });
  const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(movies).where(eq(movies.inTheaters, true));
  console.log(`ratings:`, JSON.stringify(r), `mdblist calls this script: ${mdbState.requests - before}`);
  console.log(`in theaters: ${c.n} movies; ${Math.round((Date.now() - t0) / 1000)}s`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
