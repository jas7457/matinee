/**
 * Run the TV sync until done or out of time (local / initial fill / the "TV" job in .github/workflows/sync.yml).
 * Usage: pnpm sync:tv [--force] [--minutes=40]
 *   --force      start a new discovery cycle now (otherwise a cycle restarts when the last one is 12 h old)
 *   --minutes=N  stop after N minutes (default 40); the cursor is saved, run it again to continue
 * With a DATABASE_URL in .env.local this works on the production database: run it with `tsx --env-file=.env.local`, or via pnpm (loads .env.local itself).
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import type { SyncDb } from "../src/sync/run";
import { runTvSync } from "../src/sync/tv";

async function main() {
  const force = process.argv.includes("--force");
  const parsed = Number(process.argv.find((a) => a.startsWith("--minutes="))?.split("=")[1]);
  const minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : 40;
  const end = Date.now() + minutes * 60_000;
  const db = createDb() as unknown as SyncDb;
  for (let i = 1; i <= 200 && Date.now() < end; i++) {
    // Each pass is a slice of at most 5 minutes so progress is logged and the cursor saved often.
    const s = await runTvSync(db, { deadline: Math.min(end, Date.now() + 5 * 60_000), force: force && i === 1 });
    console.log(`run ${i}:`, JSON.stringify(s));
    if (s.finished) break;
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
