/**
 * Send the web pushes of every notification that is still pending (the outbox: notifications.push_pending_at), e.g. bundles that were
 * throttled, or after the VAPID keys were added. Usage: pnpm push:pending. Safe to run any time. Needs VAPID_PRIVATE_KEY / VAPID_SUBJECT.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { deliverPendingPush } from "../src/lib/push-delivery";

async function main() {
  console.log("push:", JSON.stringify(await deliverPendingPush(createDb())));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
