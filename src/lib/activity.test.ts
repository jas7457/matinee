import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { loadActivity, selfOwner, type ActivityOwner } from "./activity";
import { activityCounts, applyActivityView, parseActivityParams } from "./activity-view";
import { toRelation } from "./friends";
import { getProfile } from "./social-queries";

const { movies, shows, userTitles, user, userSettings, friendships, userBlocks } = schema;
const T = { minCritics: 0, minAudience: 0, minVotes: 0 };
const ctx = { myServices: [], seen: new Set<number>(), thisYear: 2026 };

describe("loadActivity: one read of a person's titles, shaped for the viewer (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-activity-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });

  // a = viewer, f = a's friend, s = stranger, o = the owner whose shelves are read
  beforeEach(async () => {
    await db.delete(userBlocks);
    await db.delete(friendships);
    await db.delete(userTitles);
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of ["a", "f", "s", "o"]) {
      await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    await db.insert(friendships).values({ requesterId: "a", addresseeId: "o", status: "accepted" });
    await db.insert(friendships).values({ requesterId: "f", addresseeId: "o", status: "accepted" });
    // Movie 5 and show 5 share an id.
    await db.insert(movies).values([5, 6, 7, 8].map((id) => ({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, firstUsReleaseDate: `20${10 + id}-01-01`, homeReleaseDate: `20${10 + id}-06-01` }))).onConflictDoNothing();
    await db.insert(shows).values({ tmdbId: 5, name: "Show Five", sortName: "show five", isListed: true, firstAirDate: "2021-01-01", latestSeasonAirDate: "2025-01-01" }).onConflictDoNothing();
    const at = (d: number) => new Date(2026, 0, d);
    await db.insert(userTitles).values([
      { userId: "o", mediaType: "movie", tmdbId: 5, status: "watched", rating: 18, ratedAt: at(5), watchedAt: at(4), statusChangedAt: at(5), review: "SECRET private text", reviewVisibility: "private" },
      { userId: "o", mediaType: "movie", tmdbId: 6, status: "watched", rating: 8, ratedAt: at(6), statusChangedAt: at(6), review: "friends text", reviewVisibility: "friends" },
      { userId: "o", mediaType: "movie", tmdbId: 7, status: "want_to_watch", statusChangedAt: at(7), review: "public text", reviewVisibility: "public" },
      { userId: "o", mediaType: "tv", tmdbId: 5, status: "stopped", rating: 12, ratedAt: at(3), statusChangedAt: at(3) },
      { userId: "o", mediaType: "movie", tmdbId: 999, status: "watched", statusChangedAt: at(8) }, // no movies row: skipped
      { userId: "a", mediaType: "movie", tmdbId: 5, status: "watched", rating: 4, ratedAt: at(1) },
    ]);
  });
  const owner = async (viewer: string, handle = "o_user"): Promise<ActivityOwner> => {
    const p = (await getProfile(db, viewer, handle))!;
    return { id: p.id, relation: toRelation(p.relation), shelvesVisible: p.shelvesVisible };
  };

  it("my own titles: every shelf, movies and shows apart (same id), every review flag, stars and dates", async () => {
    const rows = await loadActivity(db, selfOwner("o"), T);
    expect(rows.map((r) => [r.mediaType, r.tmdbId, r.status])).toEqual([
      ["movie", 7, "want_to_watch"],
      ["movie", 6, "watched"],
      ["movie", 5, "watched"],
      ["tv", 5, "stopped"],
    ]);
    expect(rows.map((r) => r.key)).toEqual([7, 6, 5, -5]);
    expect(rows.find((r) => r.tmdbId === 5 && r.mediaType === "movie")).toMatchObject({ rating: 18, hasReview: true, streamDate: "2015-06-01", firstReleaseDate: "2015-01-01" });
    expect(rows.find((r) => r.mediaType === "tv")).toMatchObject({ rating: 12, show: { name: "Show Five" }, streamDate: "2025-01-01", firstReleaseDate: "2021-01-01" });
  });

  it("someone else's titles: a friend sees friends + public reviews as flags, never the private one, and never any review text", async () => {
    const rows = await loadActivity(db, await owner("a"), T);
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.hasReview).map((r) => r.tmdbId).sort()).toEqual([6, 7]);
    expect(rows.find((r) => r.tmdbId === 5 && r.mediaType === "movie")).toMatchObject({ hasReview: false, rating: 18 });
    expect(JSON.stringify(rows)).not.toContain("SECRET");
    expect(JSON.stringify(rows)).not.toContain("friends text");
    expect(rows.every((r) => !("review" in r))).toBe(true);
    // The "has review" filter and every count agree with that: the private review is not countable.
    const p = parseActivityParams({ shelf: "all", review: "1" }, "watched");
    expect(applyActivityView(rows, p, ctx).map((r) => r.tmdbId).sort()).toEqual([6, 7]);
  });

  it("a stranger to the owner: the owner's default (friends) shelves give nothing; everyone-visible shelves give public reviews only", async () => {
    expect(await loadActivity(db, await owner("s"), T)).toEqual([]);
    await db.update(userSettings).set({ shelvesVisibility: "public" }).where(eq(userSettings.userId, "o"));
    const rows = await loadActivity(db, await owner("s"), T);
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.hasReview).map((r) => r.tmdbId)).toEqual([7]);
    expect(rows.find((r) => r.tmdbId === 7)!.nowStreaming).toBe(false);
  });

  it("shelves set to private: even a friend gets nothing (ratings and dates follow the shelves setting)", async () => {
    await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "o"));
    const o = await owner("a");
    expect(o.shelvesVisible).toBe(false);
    expect(await loadActivity(db, o, T)).toEqual([]);
    // the owner still sees all of it
    expect(await loadActivity(db, selfOwner("o"), T)).toHaveLength(4);
    // a forged owner object for someone else's shelves with shelvesVisible false is just as empty
    expect(await loadActivity(db, { id: "o", relation: "friend", shelvesVisible: false }, T)).toEqual([]);
  });

  it("blocked either way: there is no profile to read (the page is a 404)", async () => {
    await db.insert(userBlocks).values({ blockerId: "o", blockedId: "a" });
    expect(await getProfile(db, "a", "o_user")).toBeNull();
    await db.delete(userBlocks);
    await db.insert(userBlocks).values({ blockerId: "a", blockedId: "o" });
    expect(await getProfile(db, "a", "o_user")).toBeNull();
  });

  it("reads only the owner's rows, caps the list, and counts follow media", async () => {
    const mine = await loadActivity(db, selfOwner("a"), T);
    expect(mine.map((r) => [r.tmdbId, r.rating])).toEqual([[5, 4]]);
    // the cap counts rows read, newest first (the newest one here has no title row and is skipped)
    expect((await loadActivity(db, selfOwner("o"), T, 3)).map((r) => r.tmdbId)).toEqual([7, 6]);
    const rows = await loadActivity(db, selfOwner("o"), T);
    expect(activityCounts(rows, "all")).toMatchObject({ all: 4, rated: 3, shelves: { watched: 2, want_to_watch: 1, stopped: 1 } });
    expect(activityCounts(rows, "tv")).toMatchObject({ all: 1, rated: 1 });
  });

  it("nowStreaming only for me: a Want-to-watch title that began streaming after it was added", async () => {
    await db.update(userTitles).set({ availableAtAdd: false, notifiedAt: new Date() }).where(eq(userTitles.userId, "o"));
    // no service row: nothing is streaming, so no chip
    expect((await loadActivity(db, selfOwner("o"), T)).some((r) => r.nowStreaming)).toBe(false);
  });
});
