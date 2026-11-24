import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { listNotifications } from "../lib/notifications";
import { addDays, todayUS } from "../lib/format";
import {
  backfillCollectionIds, dueCollections, newPartCandidates, notifySeriesArrivals, notifySeriesNewParts, refreshCollections, refreshPendingParts, storeCollection, uncheckedMovies,
} from "./collections";
import type { SyncDb } from "./run";

const { movies, userTitles, notifications, user, collections, services, providers, availability } = schema;

vi.mock("../lib/tmdb", async (orig) => {
  const real = await orig<typeof import("../lib/tmdb")>();
  return { ...real, getCollection: vi.fn(), getMovieCollectionId: vi.fn() };
});
import * as tmdb from "../lib/tmdb";

describe("movie series: collections, new-part and arrival notifications (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-col-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });

  const now = new Date("2026-06-01T16:00:00Z");
  const today = todayUS(now);
  const BECKY = 986;
  const raw = (parts: { id: number; title: string; release_date: string }[], id = BECKY) => ({ id, name: "Becky Collection", poster_path: "/p.jpg", parts });
  const movie = (tmdbId: number, over: Partial<typeof movies.$inferInsert> = {}) =>
    db.insert(movies).values({ tmdbId, title: `Movie ${tmdbId}`, sortTitle: `movie ${tmdbId}`, ...over }).onConflictDoUpdate({ target: movies.tmdbId, set: { title: `Movie ${tmdbId}`, ...over } });
  const makeUser = (id: string) => db.insert(user).values({ id, name: id, email: `${id}@example.com` }).onConflictDoNothing();
  const shelve = (userId: string, tmdbId: number, status: "watched" | "want_to_watch" | "watching", at = new Date("2026-05-01T12:00:00Z")) =>
    db.insert(userTitles).values({ userId, tmdbId, status, addedAt: at, statusChangedAt: at, watchedAt: status === "watched" ? at : null });
  const noSync = vi.fn<(db: SyncDb, id: number) => Promise<void>>(async () => {});
  const types = async (type: string) => (await db.select().from(notifications).where(eq(notifications.type, type as never))).map((n) => `${n.userId}:${n.tmdbId}`).sort();

  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(userTitles);
    await db.delete(availability);
    await db.delete(movies);
    await db.delete(collections);
    await Promise.all(["a", "b", "c"].map(makeUser));
    await db.insert(services).values({ key: "netflix", name: "Netflix", sortOrder: 1 }).onConflictDoNothing();
    await db.insert(providers).values({ id: 8, name: "Netflix", serviceKey: "netflix" }).onConflictDoNothing();
    noSync.mockClear();
    vi.mocked(tmdb.getCollection).mockReset();
    vi.mocked(tmdb.getMovieCollectionId).mockReset();
  });

  // Becky (2020) and The Wrath of Becky (2023) are out; the third is announced for Nov 4.
  const FIRST = [
    { id: 1, title: "Becky", release_date: "2020-06-05" },
    { id: 2, title: "The Wrath of Becky", release_date: "2023-05-26" },
    { id: 3, title: "The Last Temptation of Becky", release_date: "2026-11-04" },
  ];
  const seed = async () => {
    await movie(1, { collectionId: BECKY, firstUsReleaseDate: "2020-06-05" });
    await movie(2, { collectionId: BECKY, firstUsReleaseDate: "2023-05-26" });
    await storeCollection(db, raw(FIRST), new Date("2026-05-01T12:00:00Z"));
  };

  it("stores a collection compactly; a refresh keeps seenAt and stamps only new parts", async () => {
    const row = (await storeCollection(db, raw(FIRST), new Date("2026-05-01T12:00:00Z")))!;
    expect(row.parts).toHaveLength(3);
    expect(row.parts.every((p) => p.seenAt === null)).toBe(true);
    const row2 = (await storeCollection(db, raw([...FIRST, { id: 4, title: "Becky 4", release_date: "2027-03-01" }]), now))!;
    expect(row2.parts.map((p) => p.seenAt)).toEqual([null, null, null, today]);
    expect(row2.createdAt.toISOString()).toBe("2026-05-01T12:00:00.000Z"); // first storing time is kept
    expect(row2.fetchedAt.toISOString()).toBe(now.toISOString());
    expect(await db.select().from(collections)).toHaveLength(1);
    expect(await storeCollection(db, { id: 5 }, now)).toBeNull(); // junk
  });

  it("refresh is weekly, collections with a shelved movie first", async () => {
    vi.mocked(tmdb.getCollection).mockImplementation(async (id) => raw(FIRST, id) as never);
    await movie(1, { collectionId: 10 });
    await movie(2, { collectionId: 20 });
    await movie(4, { collectionId: 30 });
    await shelve("a", 2, "watched");
    expect(await dueCollections(db, now)).toEqual([20, 10, 30]);
    const r = await refreshCollections(db, Date.now() + 10_000, now);
    expect(r).toEqual({ refreshed: 3, failed: 0 });
    expect(await dueCollections(db, now)).toEqual([]); // just fetched
    expect(await dueCollections(db, new Date(now.getTime() + 8 * 86_400_000))).toHaveLength(3); // over a week later
    expect(await dueCollections(db, new Date(now.getTime() + 6 * 86_400_000))).toHaveLength(0);
  });

  it("a failing collection doesn't stop the others", async () => {
    vi.mocked(tmdb.getCollection).mockImplementation(async (id) => {
      if (id === 10) throw new Error("boom");
      return raw(FIRST, id) as never;
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await movie(1, { collectionId: 10 });
    await movie(2, { collectionId: 20 });
    expect(await refreshCollections(db, Date.now() + 10_000, now)).toEqual({ refreshed: 1, failed: 1 });
  });

  it("announces an upcoming part to people who watched an earlier one, once", async () => {
    await seed();
    await shelve("a", 1, "watched");
    await shelve("b", 2, "watched");
    await shelve("c", 1, "want_to_watch"); // hasn't watched anything
    expect(await notifySeriesNewParts(db, noSync, { now })).toBe(2);
    expect(await types("series_new_part")).toEqual(["a:3", "b:3"]);
    expect(await notifySeriesNewParts(db, noSync, { now })).toBe(0); // rerun: nothing new
    const [n] = (await listNotifications(db, "a")).filter((x) => x.type === "series_new_part");
    expect(n).toMatchObject({ tmdbId: 3, payload: { title: "The Last Temptation of Becky", series: "Becky", kind: "coming", date: "2026-11-04" } });
    expect(noSync).toHaveBeenCalledWith(db, 3); // the part's movie row was fetched first
  });

  it("uses our US dates once we have the part's row", async () => {
    await seed();
    await movie(3, { usTheatricalDate: "2026-11-06", posterPath: "/t.jpg", title: "The Last Temptation of Becky" });
    await shelve("a", 1, "watched");
    await notifySeriesNewParts(db, noSync, { now });
    const [n] = await db.select().from(notifications);
    expect(n.payload).toMatchObject({ kind: "theaters", date: "2026-11-06", posterPath: "/t.jpg" });
    expect(noSync).not.toHaveBeenCalled();
  });

  it("backfilling a collection never announces old parts; a part that is new to us and recent does", async () => {
    await movie(1, { collectionId: BECKY, firstUsReleaseDate: "2020-06-05" });
    await shelve("a", 1, "watched");
    // first storing: the 2023 part and a part from 10 days ago are the baseline, not news
    await storeCollection(db, raw([FIRST[0], FIRST[1], { id: 9, title: "Recent", release_date: addDays(today, -10) }]), now);
    expect(await notifySeriesNewParts(db, noSync, { now })).toBe(0);
    // a later refresh finds a part that came out 5 days ago: news
    await storeCollection(db, raw([FIRST[0], FIRST[1], { id: 9, title: "Recent", release_date: addDays(today, -10) }, { id: 10, title: "Fresh", release_date: addDays(today, -5) }]), now);
    expect(await notifySeriesNewParts(db, noSync, { now })).toBe(1);
    const [n] = await db.select().from(notifications);
    expect(n).toMatchObject({ tmdbId: 10 });
    expect(n.payload).toMatchObject({ kind: "out" });
    // and a part new to us but released long ago is not
    await storeCollection(db, raw([FIRST[0], FIRST[1], { id: 11, title: "Old find", release_date: "2021-01-01" }]), now);
    expect(await notifySeriesNewParts(db, noSync, { now })).toBe(0);
  });

  it("skips people who have the part on a shelf, who watched it already, or who watched the earlier part after it came out", async () => {
    await seed();
    await shelve("a", 1, "watched");
    await shelve("a", 3, "want_to_watch"); // knows about it
    await shelve("b", 1, "watched");
    await shelve("b", 3, "watched"); // somehow already seen
    const base = await newPartCandidates(db, now);
    expect(base).toHaveLength(0);
    // c watched part 1 AFTER an already-released new part appeared: no news
    await storeCollection(db, raw([...FIRST, { id: 7, title: "Seven", release_date: "2026-05-20" }]), new Date("2026-05-22T00:00:00Z"));
    await shelve("c", 1, "watched", new Date("2026-05-30T12:00:00Z"));
    expect((await newPartCandidates(db, now)).filter((c) => c.userId === "c" && c.part.id === 7)).toHaveLength(0);
    expect((await newPartCandidates(db, now)).filter((c) => c.userId === "c" && c.part.id === 3)).toHaveLength(1);
  });

  it("arrival: in theaters (or streaming, whichever first) once; users who saved the part are left to the Want-to-watch flow", async () => {
    await seed();
    await shelve("a", 1, "watched");
    await shelve("b", 2, "watched");
    await shelve("c", 1, "watched");
    await notifySeriesNewParts(db, noSync, { now });
    expect(await notifySeriesArrivals(db, now)).toBe(0); // nothing yet
    await shelve("c", 3, "want_to_watch"); // c asks for the normal flow after being told
    // opening day
    const later = new Date("2026-11-04T17:00:00Z");
    await movie(3, { usTheatricalDate: "2026-11-04", title: "The Last Temptation of Becky" });
    expect(await notifySeriesArrivals(db, later)).toBe(2);
    expect(await types("series_part_arrived")).toEqual(["a:3", "b:3"]);
    expect(await notifySeriesArrivals(db, later)).toBe(0); // once
    // streaming later: still no second one
    await movie(3, { isAvailable: true });
    await db.insert(availability).values({ movieId: 3, providerId: 8, type: "flatrate" });
    expect(await notifySeriesArrivals(db, new Date("2027-01-10T12:00:00Z"))).toBe(0);
    const arrived = (await listNotifications(db, "a")).find((x) => x.type === "series_part_arrived")!;
    expect(arrived.payload).toMatchObject({ kind: "theaters", series: "Becky", title: "The Last Temptation of Becky" });
  });

  it("arrival by streaming names the services; digital-only is its own kind", async () => {
    await seed();
    await shelve("a", 1, "watched");
    await shelve("b", 2, "watched");
    await notifySeriesNewParts(db, noSync, { now });
    await movie(3, { isAvailable: true });
    await db.insert(availability).values({ movieId: 3, providerId: 8, type: "flatrate" });
    expect(await notifySeriesArrivals(db, now)).toBe(2);
    const n = (await listNotifications(db, "a")).find((x) => x.type === "series_part_arrived")!;
    expect(n.payload).toMatchObject({ kind: "streaming", services: ["Netflix"] });
    await db.delete(notifications);
    await db.delete(availability);
    await movie(3, { isAvailable: false, usTheatricalDate: null, usDigitalDate: "2026-05-30" });
    await notifySeriesNewParts(db, noSync, { now });
    // "out" kind announcements have no arrival; this one was announced as coming
    expect(await notifySeriesArrivals(db, now)).toBe(2);
    expect((await listNotifications(db, "a")).find((x) => x.type === "series_part_arrived")!.payload).toMatchObject({ kind: "digital" });
  });

  it("an announcement for something already out ('out') has no arrival notification", async () => {
    await movie(1, { collectionId: BECKY, firstUsReleaseDate: "2020-06-05" });
    await shelve("a", 1, "watched");
    await storeCollection(db, raw([FIRST[0]]), new Date("2026-05-01T00:00:00Z"));
    await storeCollection(db, raw([FIRST[0], { id: 12, title: "Out", release_date: addDays(today, -3) }]), now);
    expect(await notifySeriesNewParts(db, noSync, { now })).toBe(1);
    await movie(12, { usTheatricalDate: addDays(today, -3) });
    expect(await notifySeriesArrivals(db, now)).toBe(0);
  });

  it("waiting parts are re-fetched about once a day, until they arrive", async () => {
    await seed();
    await shelve("a", 1, "watched");
    await notifySeriesNewParts(db, noSync, { now });
    noSync.mockClear();
    await movie(3, { detailsFetchedAt: new Date(now.getTime() - 3_600_000) }); // an hour ago
    expect(await refreshPendingParts(db, noSync, Date.now() + 10_000, now)).toBe(0);
    await movie(3, { detailsFetchedAt: new Date(now.getTime() - 30 * 3_600_000) });
    expect(await refreshPendingParts(db, noSync, Date.now() + 10_000, now)).toBe(1);
    expect(noSync).toHaveBeenCalledWith(db, 3);
  });

  it("targeted backfill: saved movies first, then upcoming, then 2024+; reads belongs_to_collection with one plain call each", async () => {
    await movie(1, { isListed: true, firstUsReleaseDate: "2010-01-01", tmdbPopularity: 99 });
    await movie(2, { isListed: true, firstUsReleaseDate: "2025-03-01", tmdbPopularity: 5 });
    await movie(3, { isListed: false, upcomingTheatricalDate: addDays(todayUS(), 40), tmdbPopularity: 1 });
    await movie(4, { isListed: false, firstUsReleaseDate: "2001-01-01" }); // unlisted old: never in the targeted tiers
    await movie(5, { isListed: true, firstUsReleaseDate: "2015-01-01", collectionCheckedAt: new Date() }); // done
    await movie(6, { isListed: false, firstUsReleaseDate: "2002-02-02", tmdbPopularity: 0 });
    await shelve("a", 6, "watched");
    expect(await uncheckedMovies(db, 50, ["shelved", "upcoming", "recent"])).toEqual([6, 3, 2]);
    expect(await uncheckedMovies(db, 50)).toEqual([6, 3, 2, 1]);

    vi.mocked(tmdb.getMovieCollectionId).mockImplementation(async (id) => {
      if (id === 3) return BECKY;
      if (id === 2) throw new tmdb.TmdbError("nope", 404);
      return null;
    });
    const r = await backfillCollectionIds(db, [6, 3, 2]);
    expect(r).toEqual({ checked: 3, inSeries: 1, failed: 0 });
    const rows = await db.select({ id: movies.tmdbId, c: movies.collectionId, at: movies.collectionCheckedAt }).from(movies);
    expect(rows.find((x) => x.id === 3)).toMatchObject({ c: BECKY });
    expect(rows.find((x) => x.id === 6)!.c).toBeNull();
    expect(rows.find((x) => x.id === 6)!.at).not.toBeNull(); // checked, so "no series" is remembered
    expect(await uncheckedMovies(db, 50)).toEqual([1]);
  });
});
