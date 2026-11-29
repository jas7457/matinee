import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { loadActivity, selfOwner } from "../lib/activity";
import { getTitleStates, removeTitle, setStatus } from "../lib/titles";
import { loadOrMigrateProfile } from "../lib/profile";
import { listNotifications, markAllRead, unreadCount } from "../lib/notifications";
import { dueWatchlistMovies, notifyNowStreaming, runWatchlistSync } from "./watchlist";
import type { SyncDb } from "./run";

const { movies, userTitles, notifications, user, providers, services, availability } = schema;

describe("watchlist + now-streaming notifications (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-wl-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });

  const movie = (tmdbId: number, over: Partial<typeof movies.$inferInsert> = {}) =>
    db.insert(movies).values({ tmdbId, title: `Movie ${tmdbId}`, sortTitle: `movie ${tmdbId}`, ...over }).onConflictDoUpdate({ target: movies.tmdbId, set: { title: `Movie ${tmdbId}`, ...over } });
  const makeUser = (id: string) => db.insert(user).values({ id, name: id, email: `${id}@example.com` }).onConflictDoNothing();
  const noFetch = vi.fn(async () => {});
  const addToWatchlist = async (_db: SyncDb, userId: string, tmdbId: number, fetchMovie: (id: number) => Promise<void>) => {
    await setStatus(db, userId, { tmdbId, status: "want_to_watch" }, fetchMovie);
    const [r] = await db.select().from(userTitles).where(and(eq(userTitles.userId, userId), eq(userTitles.tmdbId, tmdbId)));
    return { availableAtAdd: r.availableAtAdd };
  };

  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(userTitles);
    await db.delete(availability);
    await db.delete(movies);
    await Promise.all(["a", "b", "c"].map(makeUser));
    await db.insert(services).values({ key: "netflix", name: "Netflix", sortOrder: 1 }).onConflictDoNothing();
    await db.insert(providers).values({ id: 8, name: "Netflix", serviceKey: "netflix" }).onConflictDoNothing();
    noFetch.mockClear();
  });

  const becomesAvailable = async (id: number) => {
    await movie(id, { isAvailable: true, detailsFetchedAt: new Date() });
    await db.insert(availability).values({ movieId: id, providerId: 8, type: "flatrate" }).onConflictDoNothing();
  };

  it("want-to-watch add / remove are idempotent and keep the first added_at", async () => {
    await movie(1, { isAvailable: false });
    const first = await addToWatchlist(db, "a", 1, noFetch);
    expect(first.availableAtAdd).toBe(false);
    const [row1] = await db.select().from(userTitles).where(eq(userTitles.userId, "a"));
    await new Promise((r) => setTimeout(r, 15));
    await addToWatchlist(db, "a", 1, noFetch); // again: no duplicate, same added_at
    const rows = await db.select().from(userTitles).where(eq(userTitles.userId, "a"));
    expect(rows).toHaveLength(1);
    expect(rows[0].addedAt.getTime()).toBe(row1.addedAt.getTime());
    expect(noFetch).not.toHaveBeenCalled(); // the movie was already known

    await removeTitle(db, "a", { tmdbId: 1 });
    await removeTitle(db, "a", { tmdbId: 1 }); // again: nothing happens
    expect(await db.select().from(userTitles)).toHaveLength(0);
  });

  it("accepts a movie we don't know yet (fetches it first) and fails for an unknown id", async () => {
    const fetchMovie = vi.fn(async (id: number) => void (await movie(id, { isAvailable: false })));
    await addToWatchlist(db, "a", 777, fetchMovie);
    expect(fetchMovie).toHaveBeenCalledWith(777, "movie");
    expect(Object.keys(await getTitleStates(db, "a"))).toEqual(["777"]);
    await expect(addToWatchlist(db, "a", 778, async () => {})).rejects.toThrow("Movie not found");
    await expect(addToWatchlist(db, "a", -1, noFetch)).rejects.toThrow();
  });

  it("records whether it was already streamable when saved", async () => {
    await becomesAvailable(2);
    expect((await addToWatchlist(db, "a", 2, noFetch)).availableAtAdd).toBe(true);
  });

  it("job: becomes available → exactly one notification per eligible user, and reruns add none", async () => {
    await movie(10, { isAvailable: false, posterPath: "/p.jpg" });
    await addToWatchlist(db, "a", 10, noFetch);
    await addToWatchlist(db, "b", 10, noFetch);
    expect(await notifyNowStreaming(db)).toBe(0); // still not streaming

    await becomesAvailable(10);
    // c saves it only now, when it is already available: nothing to be notified about
    await addToWatchlist(db, "c", 10, noFetch);

    expect(await notifyNowStreaming(db)).toBe(2);
    expect(await notifyNowStreaming(db)).toBe(0); // rerun: no duplicates
    const all = await db.select().from(notifications);
    expect(all.map((n) => n.userId).sort()).toEqual(["a", "b"]);
    expect(all[0]).toMatchObject({ type: "now_streaming", tmdbId: 10, readAt: null });
    expect(all[0].payload).toEqual({ services: ["Netflix"] }); // no title / poster copy: the bell looks them up
    const wl = await db.select().from(userTitles).where(eq(userTitles.tmdbId, 10));
    expect(wl.find((w) => w.userId === "a")!.notifiedAt).not.toBeNull();
    expect(wl.find((w) => w.userId === "c")!.notifiedAt).toBeNull();
  });

  it("job: a movie already available when saved never notifies", async () => {
    await becomesAvailable(11);
    await addToWatchlist(db, "a", 11, noFetch);
    expect(await notifyNowStreaming(db)).toBe(0);
    expect(await db.select().from(notifications)).toHaveLength(0);
  });

  it("job: re-checks due movies through the sync, then notifies; recently checked ones are skipped", async () => {
    await movie(20, { isAvailable: false, detailsFetchedAt: new Date(Date.now() - 48 * 3_600_000) });
    await movie(21, { isAvailable: false, detailsFetchedAt: new Date() }); // checked just now
    await addToWatchlist(db, "a", 20, noFetch);
    await addToWatchlist(db, "a", 21, noFetch);
    expect(await dueWatchlistMovies(db)).toEqual([20]);

    const sync = vi.fn(async (_db: SyncDb, id: number) => void (await becomesAvailable(id)));
    const res = await runWatchlistSync(db, sync, { deadline: Date.now() + 10_000 });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ checked: 1, failed: 0, notified: 1 });
    const n = await db.select().from(notifications).where(and(eq(notifications.userId, "a")));
    expect(n.map((x) => x.tmdbId)).toEqual([20]);
  });

  it("job: a failing check doesn't stop the others, and past the deadline nothing is fetched", async () => {
    await movie(30, { isAvailable: false });
    await movie(31, { isAvailable: false });
    await addToWatchlist(db, "a", 30, noFetch);
    await addToWatchlist(db, "a", 31, noFetch);
    const sync = vi.fn(async (_db: SyncDb, id: number) => {
      if (id === 30) throw new Error("TMDB down");
      await becomesAvailable(id);
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await runWatchlistSync(db, sync, { deadline: Date.now() + 10_000 });
    expect(res).toMatchObject({ checked: 1, failed: 1, notified: 1 });
    errors.mockRestore();

    const late = vi.fn(async () => {});
    await runWatchlistSync(db, late, { deadline: Date.now() - 1 });
    expect(late).not.toHaveBeenCalled();
  });

  it("notifications: unread count, list and mark-all-read; the watchlist lists newest first", async () => {
    await movie(40, { isAvailable: false });
    await movie(41, { isAvailable: false });
    await addToWatchlist(db, "a", 40, noFetch);
    await new Promise((r) => setTimeout(r, 10));
    await addToWatchlist(db, "a", 41, noFetch);
    expect((await loadActivity(db, selfOwner("a"), { minCritics: 0, minAudience: 0, minVotes: 0 })).filter((e) => e.status === "want_to_watch").map((e) => e.movie.tmdbId)).toEqual([41, 40]);

    await becomesAvailable(40);
    await notifyNowStreaming(db);
    expect(await unreadCount(db, "a")).toBe(1);
    expect((await listNotifications(db, "a"))[0]).toMatchObject({ tmdbId: 40, read: false });
    const wl = (await loadActivity(db, selfOwner("a"), { minCritics: 0, minAudience: 0, minVotes: 0 })).filter((e) => e.status === "want_to_watch");
    expect(wl.find((e) => e.movie.tmdbId === 40)!.nowStreaming).toBe(true);
    expect(wl.find((e) => e.movie.tmdbId === 41)!.nowStreaming).toBe(false);
    await markAllRead(db, "a");
    await markAllRead(db, "a");
    expect(await unreadCount(db, "a")).toBe(0);
    expect(await unreadCount(db, "b")).toBe(0);
  });

  it("deleting a user deletes their watchlist and notifications", async () => {
    await movie(50, { isAvailable: false });
    await addToWatchlist(db, "b", 50, noFetch);
    await becomesAvailable(50);
    await notifyNowStreaming(db);
    await db.delete(user).where(eq(user.id, "b"));
    expect(await db.select().from(userTitles)).toHaveLength(0);
    expect(await db.select().from(notifications)).toHaveLength(0);
  });

  it("sign-in: cookie prefs move into an empty profile once; a profile with data wins over the cookie", async () => {
    const cookie = { services: "netflix,hulu", lang: "all", critics: "5" };
    expect(await loadOrMigrateProfile(db, "a", {})).toEqual({}); // nothing to migrate: no row is created
    expect(await db.select().from(schema.userSettings)).toHaveLength(0);

    expect(await loadOrMigrateProfile(db, "a", cookie)).toEqual(cookie);
    const [row] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, "a"));
    expect(row).toMatchObject({ services: ["netflix", "hulu"], languages: [], minCritics: 5, minAudience: null });

    // another browser with different cookie prefs: the profile wins
    expect(await loadOrMigrateProfile(db, "a", { services: "max" })).toEqual({ services: "netflix,hulu", lang: "all", critics: "5" });
    await db.delete(schema.userSettings);
  });

  it("job: only 'want to watch' items notify (moving to watching / watched cancels it)", async () => {
    await movie(60, { isAvailable: false });
    await addToWatchlist(db, "a", 60, noFetch);
    await addToWatchlist(db, "b", 60, noFetch);
    await setStatus(db, "b", { tmdbId: 60, status: "watched" }, noFetch);
    await becomesAvailable(60);
    expect(await notifyNowStreaming(db)).toBe(1);
    expect((await db.select().from(notifications)).map((n) => n.userId)).toEqual(["a"]);
  });
});
