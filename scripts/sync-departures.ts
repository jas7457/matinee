/**
 * Streaming departure alerts (Streaming Availability API `changes`): the sweep + the notifier. See src/sync/departures.ts.
 * Usage: pnpm sync:departures [--force]   (--force ignores the 3-day schedule; it still stays inside the month's 80 calls)
 * Part of every `pnpm sync` run already; this is for running it by hand. With a DATABASE_URL in .env.local this works on the production database.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import type { SyncDb } from "../src/sync/run";
import { runDeparturesSync } from "../src/sync/departures";

async function main() {
  const db = createDb() as unknown as SyncDb;
  const s = await runDeparturesSync(db, { force: process.argv.includes("--force") });
  console.log(JSON.stringify(s, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
