import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { NEW_SHOWS_DAILY_BUDGET, ensureShowBudgeted, fetchShowRatingsOnDemand, showDetailsStale, showRatingsWanted } from "./tv-ondemand";
import type { SyncDb } from "./run";

const { shows, showRatings, syncState } = schema;

describe("on-demand shows (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-tvod-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  beforeEach(async () => {
    await db.delete(showRatings);
    await db.delete(shows);
    await db.delete(syncState);
  });
  const insert = (id: number) => db.insert(shows).values({ tmdbId: id, name: "X", sortName: "x" });

  it("fetches an unknown show once, never re-fetches a known one", async () => {
    const fetchShow = vi.fn(async (_db: SyncDb, id: number) => void (await insert(id)));
    expect(await ensureShowBudgeted(db, 5, fetchShow)).toBe("ok");
    expect(await ensureShowBudgeted(db, 5, fetchShow)).toBe("ok");
    expect(fetchShow).toHaveBeenCalledTimes(1);
  });

  it("remembers ids TMDB doesn't know (no repeat fetch) and stops at the daily budget", async () => {
    const none = vi.fn(async () => {});
    expect(await ensureShowBudgeted(db, 404001, none)).toBe("missing");
    expect(await ensureShowBudgeted(db, 404001, none)).toBe("missing");
    expect(none).toHaveBeenCalledTimes(1);
    const today = new Date().toISOString().slice(0, 10);
    await db.insert(syncState).values({ key: "ondemand_shows", value: { date: today, count: NEW_SHOWS_DAILY_BUDGET } }).onConflictDoUpdate({ target: syncState.key, set: { value: { date: today, count: NEW_SHOWS_DAILY_BUDGET } } });
    expect(await ensureShowBudgeted(db, 404002, none)).toBe("budget");
    expect(none).toHaveBeenCalledTimes(1);
  });

  it("looks scores up once on MDBList, stores them, and respects the page-view budget", async () => {
    await insert(7);
    await db.update(shows).set({ status: "Returning Series", latestSeasonAirDate: new Date().toISOString().slice(0, 10), isAvailable: true, isListed: true }).where(eq(shows.tmdbId, 7));
    const lookup = vi.fn(async () => ({ ids: { tmdb: 7 }, ratings: [{ source: "tomatoes", score: 88, votes: 120 }, { source: "imdb", value: 7.4, score: 74, votes: 9000 }] }));
    expect(await fetchShowRatingsOnDemand(db, 7, { reserve: async () => false, lookup })).toBe("budget");
    expect(lookup).not.toHaveBeenCalled();
    expect(await fetchShowRatingsOnDemand(db, 7, { reserve: async () => true, lookup })).toBe("fetched");
    expect(lookup).toHaveBeenCalledWith(7, "show");
    const [r] = await db.select().from(showRatings).where(eq(showRatings.showId, 7));
    expect(r).toMatchObject({ rtCritic: 88, rtCriticCount: 120, imdbRating: 7.4, imdbVotes: 9000 });
    expect(r.nextRefreshAt!.getTime()).toBeGreaterThan(Date.now());
    // a failing lookup stores nothing; an unknown show is "failed"
    expect(await fetchShowRatingsOnDemand(db, 999, { reserve: async () => true, lookup: async () => null })).toBe("failed");
    expect(await fetchShowRatingsOnDemand(db, 7, { reserve: async () => true, lookup: async () => { throw new Error("boom"); } })).toBe("failed");
  });

  it("helpers: ratings wanted / details stale", () => {
    const now = new Date();
    expect(showRatingsWanted(null)).toBe(true);
    expect(showRatingsWanted({ fetchedAt: now, nextRefreshAt: new Date(now.getTime() + 1e6) }, now)).toBe(false);
    expect(showRatingsWanted({ fetchedAt: now, nextRefreshAt: new Date(now.getTime() - 1) }, now)).toBe(true);
    expect(showDetailsStale({ isAvailable: false, isListed: false, detailsFetchedAt: new Date(now.getTime() - 2 * 86_400_000) }, now)).toBe(true);
    expect(showDetailsStale({ isAvailable: true, isListed: true, detailsFetchedAt: null }, now)).toBe(false);
  });
});
