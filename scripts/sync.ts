/**
 * Run the sync until done (local / backfill). Usage: pnpm sync [--minutes=N]
 * `--minutes` (default 75): stop starting new passes after this long, so the job ends cleanly (its push notifications are delivered) instead of being
 * cancelled by the workflow's `timeout-minutes` (90). Everything is resumable: the next run continues the cycle.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { runSync, type SyncDb } from "../src/sync/run";
import { deliverPendingPush } from "../src/lib/push-delivery";

async function main() {
  const db = createDb() as unknown as SyncDb;
  const minutes = Number(process.argv.find((a) => a.startsWith("--minutes="))?.slice("--minutes=".length)) || 75;
  const stopAt = Date.now() + minutes * 60_000;
  for (let i = 1; i <= 200; i++) {
    const left = stopAt - Date.now();
    if (left < 60_000) {
      console.log(`stopping after ${minutes} minutes; the cycle continues on the next run`);
      break;
    }
    const s = await runSync(db, { budgetMs: Math.min(5 * 60_000, left - 30_000) });
    console.log(`run ${i}:`, JSON.stringify(s));
    if (s.finished) break;
  }
  // Web push for the notifications this run created (the outbox: notifications.push_pending_at). Never throws; no-op without VAPID keys.
  console.log("push:", JSON.stringify(await deliverPendingPush(db)));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
