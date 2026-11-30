/**
 * Back catalog backfill, resumable: `pnpm sync:backfill` runs the step (discover year by year, newest first, fetch what's new, rate the
 * most notable first within today's MDBList allowance) in 5-minute chunks until it is done or `--runs N` chunks have run.
 * `--force` starts a fresh scan even when the last one finished. The daily sync (`pnpm sync`) continues it too.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { REFERENCE_COUNTRY, parseCountry } from "../src/lib/countries";
/** `--country=CA`: another country's step (default: the reference country). */
const country = parseCountry(process.argv.find((a) => a.startsWith("--country="))?.split("=")[1]) ?? REFERENCE_COUNTRY;

import { mdbState } from "../src/lib/mdblist";
import { SYNC_CONFIG } from "../src/sync/config";
import { runBackfillSync } from "../src/sync/backfill";
import { relistAll, runRatings, syncMovie, type SyncDb } from "../src/sync/run";

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const runsArg = args.indexOf("--runs");
  const maxRuns = runsArg >= 0 ? Number(args[runsArg + 1]) : 200;
  const noRatings = args.includes("--no-ratings");
  const db = createDb() as unknown as SyncDb;
  const callsBefore = mdbState.requests;
  for (let i = 1; i <= maxRuns; i++) {
    const t0 = Date.now();
    const b = await runBackfillSync(db, syncMovie, { deadline: t0 + 5 * 60_000, relistAll, force: force && i === 1, country });
    console.log(`run ${i}:`, JSON.stringify(b), `${Math.round((Date.now() - t0) / 1000)}s`);
    if (b.done) break;
  }
  if (!noRatings) {
    const r = await runRatings(db, Date.now() + 10 * 60_000, { backfillOnly: true });
    console.log("ratings:", JSON.stringify(r), "mdblist calls this script:", mdbState.requests - callsBefore, "daily backfill cap:", SYNC_CONFIG.backfill.mdblistDailyCap);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
