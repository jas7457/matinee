/**
 * TV tracking step: seasons + episodes of tracked shows, and the TV notifications (one per release day). Resumable and safe to run any time.
 * Usage: pnpm sync:tv-tracking [--minutes=10]
 * Runs after `pnpm sync:tv` in the "sync-tv" job of .github/workflows/sync.yml (fresh availability first). With a DATABASE_URL in .env.local this
 * works on the production database: run it with `tsx --env-file=.env.local` (or via pnpm).
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import type { SyncDb } from "../src/sync/run";
import { syncShow } from "../src/sync/tv";
import { runTvTrackingSync } from "../src/sync/tv-notify";
import { deliverPendingPush } from "../src/lib/push-delivery";

async function main() {
  const parsed = Number(process.argv.find((a) => a.startsWith("--minutes="))?.split("=")[1]);
  const minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
  const db = createDb() as unknown as SyncDb;
  const s = await runTvTrackingSync(db, { deadline: Date.now() + minutes * 60_000, syncShow });
  console.log("tv tracking:", JSON.stringify(s));
  // Web push for the notifications this run created (outbox: notifications.push_pending_at). Never throws; no-op without VAPID keys.
  console.log("push:", JSON.stringify(await deliverPendingPush(db)));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
