import type { PgDatabase } from "drizzle-orm/pg-core";
import type * as schema from "../db/schema";
import { pushConfigured } from "./push-config";
import { deliverPendingPush } from "./push-delivery";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/**
 * Request-time notifications (friend request, list joined…) call this right after inserting: once the response is on its way (`after`) the pending
 * rows of those users are pushed (src/lib/push-delivery.ts). Does nothing (no query at all) until the server has its VAPID keys, never throws and never
 * delays the request. Outside a request (tests, scripts) there is no `after`, so it simply runs.
 */
export async function pushSoon(db: Db, userIds: string[]): Promise<void> {
  if (!pushConfigured() || userIds.length === 0) return;
  const job = () => deliverPendingPush(db, { userIds }).then(() => undefined);
  try {
    const { after } = await import("next/server");
    after(job);
  } catch {
    await job();
  }
}
