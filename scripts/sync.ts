/** Run the sync until done (local / backfill). Usage: pnpm sync */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { runSync, type SyncDb } from "../src/sync/run";
import { deliverPendingPush } from "../src/lib/push-delivery";

async function main() {
  const db = createDb() as unknown as SyncDb;
  for (let i = 1; i <= 200; i++) {
    const s = await runSync(db, { budgetMs: 5 * 60_000 });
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
