import "server-only";
import { after } from "next/server";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type * as schema from "../db/schema";
import type { ReviewWrite } from "./friend-review";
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
