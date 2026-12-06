/**
 * The one writer of MDBList scores into `ratings` / `show_ratings` (the daily movie pass, the show pass and both page-view lookups):
 * merge the fresh answer into the stored row per source group (`mergeRatings`) and upsert, in one transaction that locks the stored
 * rows, so a page view and the sync can't overwrite each other's merge.
 */
import { inArray } from "drizzle-orm";
import { ratings, showRatings } from "../db/schema";
import { mergeRatings, withoutBadRt, type ParsedRatings } from "../lib/mdblist";
import type { SyncDb } from "./run";

export type RatingsKind = "movie" | "show";

/**
 * `rows`: one fresh answer per title (an empty `parseRatings([])` for a title MDBList doesn't know: it still gets a row, so we don't ask
 * again before its refresh date). `next` picks `next_refresh_at` from the merged scores and the Tomatometer's blank-run count.
 */
export async function mergeAndUpsertRatings(
  db: SyncDb,
  kind: RatingsKind,
  rows: { id: number; parsed: ParsedRatings }[],
  now: Date,
  next: (id: number, merged: ParsedRatings, rtBlankRuns: number) => Date,
): Promise<void> {
  if (!rows.length) return;
  // Both tables have the same columns apart from the id's name; one code path, typed as the movie table.
  const t = (kind === "movie" ? ratings : showRatings) as typeof ratings;
  const idCol = kind === "movie" ? ratings.movieId : (showRatings.showId as unknown as typeof ratings.movieId);
  const idKey = kind === "movie" ? "movieId" : "showId";
  const ids = rows.map((r) => r.id).sort((a, b) => a - b);
  await db.transaction(async (tx) => {
    // Ordered locking: two writers with overlapping ids can't deadlock.
    const stored = await tx.select().from(t).where(inArray(idCol, ids)).orderBy(idCol).for("update");
    const byId = new Map(stored.map((r) => [(r as Record<string, unknown>)[idKey] as number, r]));
    for (const { id, parsed } of rows) {
      const old = byId.get(id);
      const { ratings: merged, blankRuns } = mergeRatings(old ? withoutBadRt(kind, id, old) : old, withoutBadRt(kind, id, parsed), old?.blankRuns, now);
      const set = { ...merged, blankRuns, fetchedAt: now, nextRefreshAt: next(id, merged, blankRuns.rt?.n ?? 0) };
      await tx.insert(t).values({ [idKey]: id, ...set } as typeof ratings.$inferInsert).onConflictDoUpdate({ target: idCol, set });
    }
  });
}
