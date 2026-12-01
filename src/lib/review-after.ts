import "server-only";
import { after } from "next/server";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type * as schema from "../db/schema";
import type { ReviewWrite } from "./friend-review";
import { retractFriendReview } from "./friend-review-bundles";
import { notifyFriendsOfReview } from "./friend-review-notify";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/**
 * The `afterWrite` the review actions pass: once the response is on its way (`after`), tell the author's friends (bundled, see
 * friend-review-notify.ts). Outside a request (tests, scripts) there is no `after`, so it simply runs and is awaited.
 */
export function tellFriendsAfter(db: Db, authorId: string): (w: ReviewWrite) => void | Promise<void> {
  return (w) => {
    const job = () => notifyFriendsOfReview(db, authorId, w).then(() => undefined);
    try {
      after(job);
    } catch {
      return job();
    }
  };
}

/**
 * A title with a shared review left the shelf (its row, review included, was deleted): take the review back out of friends' recent bundles, after the
 * response, like deleting the review does. Never throws (a bell must not fail a removal). Outside a request it runs and is awaited.
 */
export function retractAfter(db: Db, authorId: string, ref: { kind: "movie" | "tv"; tmdbId: number }): void | Promise<void> {
  const job = () => retractFriendReview(db, authorId, ref).catch((e) => console.error("retract failed:", e instanceof Error ? e.message : e));
  try {
    after(job);
  } catch {
    return job();
  }
}
