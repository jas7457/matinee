/**
 * IMDb episode ratings from OMDb for the cached seasons of TV shows (see src/sync/omdb.ts). Resumable and safe to run any time; without
 * OMDB_API_KEY it logs and exits cleanly. Usage: pnpm sync:omdb [--minutes=6] [--max=800]   (--max: stop after that many requests, e.g. 20 for a local try)
 * Runs last in the "sync-tv" job of .github/workflows/sync.yml. With a DATABASE_URL in .env.local this works on the production database.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import type { SyncDb } from "../src/sync/run";
import { runOmdbSync } from "../src/sync/omdb";

const arg = (name: string) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1]);

async function main() {
  const minutes = arg("minutes");
  const max = arg("max");
  const db = createDb() as unknown as SyncDb;
  const s = await runOmdbSync(db, {
    apiKey: process.env.OMDB_API_KEY?.trim() || undefined,
    deadline: Date.now() + (Number.isFinite(minutes) && minutes > 0 ? minutes : 6) * 60_000,
    maxCalls: Number.isFinite(max) && max > 0 ? max : undefined,
    log: (m) => console.log(m),
  });
  console.log("omdb:", JSON.stringify(s));
  if (s.stop === "key") {
    // Visible in the Actions run (annotation + failed step): a refused key means no episode ratings are being updated.
    console.log("::warning title=OMDb::OMDb refused the API key (Invalid API key!); episode ratings are not being updated. Check the OMDB_API_KEY secret.");
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
