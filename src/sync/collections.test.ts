import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { listNotifications, unreadCount } from "../lib/notifications";
import { addDays, todayUS } from "../lib/format";
import {
  backfillCollectionIds, dueCollections, refreshCollections, runCollectionsSync, storeCollection, uncheckedMovies,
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

  it("creates no notifications any more: series alerts were removed (watchers, upcoming and new parts included)", async () => {
    await seed();
    await shelve("a", 1, "watched");
    await shelve("b", 2, "watched");
    vi.mocked(tmdb.getCollection).mockResolvedValue(raw([...FIRST, { id: 4, title: "Becky 4", release_date: today }]) as never);
    await movie(1, { collectionId: BECKY });
    expect(await runCollectionsSync(db, { deadline: Date.now() + 10_000 })).toMatchObject({ failed: 0 });
    expect(await db.select().from(notifications)).toEqual([]);
  });

  it("old series rows stay in the table but are neither listed nor counted as unread", async () => {
    const base = { userId: "a", mediaType: "movie" as const, tmdbId: 3, createdAt: now };
    await db.insert(notifications).values([
      { ...base, type: "series_new_part", payload: { title: "x", posterPath: null, series: "Becky", kind: "coming", date: "2026-11-04", service: null } as never },
      { ...base, type: "series_part_arrived", payload: { title: "x", posterPath: null, series: "Becky", kind: "theaters", services: [] } as never },
      { ...base, type: "now_in_theaters", payload: { title: "Movie", posterPath: null } },
    ]);
    expect((await listNotifications(db, "a")).map((n) => n.type)).toEqual(["now_in_theaters"]);
    expect(await unreadCount(db, "a")).toBe(1);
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
