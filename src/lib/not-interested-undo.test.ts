import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { addDays, todayUS } from "./format";
import { DEFAULT_FILTERS, type MovieFilters } from "./movie-filters";
import { NOT_INTERESTED_MAX, clearNotInterested, isNotInterested, setNotInterested, undoNotInterested } from "./not-interested";
import { queryMovies } from "./movies-query";
import { getActivity } from "./social-queries";
import { setStatus } from "./titles";

const db = drizzle("memory://", { schema: s });
const noFetch = vi.fn(async () => {});
const mf = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], ...o });

const shelf = async (u: string, id: number, mediaType: "movie" | "tv" = "movie") =>
  (await db.select().from(s.userTitles).where(and(eq(s.userTitles.userId, u), eq(s.userTitles.mediaType, mediaType), eq(s.userTitles.tmdbId, id))))[0];
const niRow = async (u: string, id: number, mediaType: "movie" | "tv" = "movie") =>
  (await db.select().from(s.userNotInterested).where(and(eq(s.userNotInterested.userId, u), eq(s.userNotInterested.mediaType, mediaType), eq(s.userNotInterested.tmdbId, id))))[0];

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
});

beforeEach(async () => {
  await db.delete(s.friendships);
  await db.delete(s.userNotInterested);
  await db.delete(s.userTitles);
  await db.delete(s.movies);
  await db.delete(s.shows);
  await db.delete(s.userSettings);
  await db.delete(s.user);
  for (const id of ["a", "b"]) {
    await db.insert(s.user).values({ id, name: id, email: `${id}@example.com` });
    await db.insert(s.userSettings).values({ userId: id, handle: `${id}_user` });
  }
  for (const id of [1, 2, 3]) await db.insert(s.movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, isListed: true });
  await db.insert(s.shows).values({ tmdbId: 1, name: "Show 1", sortName: "show 1", originalLanguage: "en", tmdbPopularity: 1, isListed: true, status: "Returning Series" });
  noFetch.mockClear();
});

/** A Want to watch row with every restorable value set to something a fresh write would not produce. */
const wantRow = (id: number, o: Partial<typeof s.userTitles.$inferInsert> = {}) =>
  db.insert(s.userTitles).values({
    userId: "a",
    tmdbId: id,
    status: "want_to_watch",
    addedAt: new Date("2026-01-02T03:04:05Z"),
    statusChangedAt: new Date("2026-01-03T03:04:05Z"),
    availableAtAdd: true,
    notifiedAt: new Date("2026-01-04T03:04:05Z"),
    ...o,
  });

describe("exact undo", () => {
  it("restores added_at, status_changed_at, available_at_add and notified_at; a plain re-add would not", async () => {
    await wantRow(1);
    expect(await setNotInterested(db, "a", { tmdbId: 1 })).toEqual({ removedFromWant: true });
    expect(await shelf("a", 1)).toBeUndefined();
    expect(await niRow("a", 1)).toMatchObject({ hadShelf: true, prevAvailableAtAdd: true });

    expect(await undoNotInterested(db, "a", { tmdbId: 1 })).toEqual({ restored: true });
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(false);
    expect(await shelf("a", 1)).toMatchObject({
      status: "want_to_watch",
      addedAt: new Date("2026-01-02T03:04:05Z"),
      statusChangedAt: new Date("2026-01-03T03:04:05Z"),
      availableAtAdd: true,
      notifiedAt: new Date("2026-01-04T03:04:05Z"),
      watchedAt: null,
      rating: null,
      review: null,
    });

    // Contrast: the old client path (setStatus after the mark) loses them.
    await wantRow(2);
    await setNotInterested(db, "a", { tmdbId: 2 });
    await setStatus(db, "a", { tmdbId: 2, status: "want_to_watch" }, noFetch);
    expect((await shelf("a", 2)).addedAt.getTime()).toBeGreaterThan(new Date("2026-02-01").getTime());
  });

  it("keeps the shelf order: the restored row sorts where it was among the others", async () => {
    await wantRow(1, { statusChangedAt: new Date("2026-01-01T00:00:00Z") });
    await wantRow(2, { statusChangedAt: new Date("2026-01-02T00:00:00Z") });
    await wantRow(3, { statusChangedAt: new Date("2026-01-03T00:00:00Z") });
    await setNotInterested(db, "a", { tmdbId: 2 });
    await undoNotInterested(db, "a", { tmdbId: 2 });
    const order = (await db.select().from(s.userTitles).where(eq(s.userTitles.userId, "a"))).sort((x, y) => y.statusChangedAt.getTime() - x.statusChangedAt.getTime()).map((r) => r.tmdbId);
    expect(order).toEqual([3, 2, 1]);
  });

  it("works for shows, and a title that was not on Want to watch just loses the mark", async () => {
    await wantRow(1).then(() => db.update(s.userTitles).set({ mediaType: "tv" }).where(eq(s.userTitles.tmdbId, 1)));
    expect(await setNotInterested(db, "a", { tmdbId: 1, mediaType: "tv" })).toEqual({ removedFromWant: true });
    expect(await undoNotInterested(db, "a", { tmdbId: 1, mediaType: "tv" })).toEqual({ restored: true });
    expect((await shelf("a", 1, "tv")).addedAt).toEqual(new Date("2026-01-02T03:04:05Z"));

    expect(await setNotInterested(db, "a", { tmdbId: 3 })).toEqual({ removedFromWant: false });
    expect(await niRow("a", 3)).toMatchObject({ hadShelf: false, prevAddedAt: null });
    expect(await undoNotInterested(db, "a", { tmdbId: 3 })).toEqual({ restored: false });
    expect(await isNotInterested(db, "a", "movie", 3)).toBe(false);
    expect(await shelf("a", 3)).toBeUndefined();
  });

  it("is idempotent, per user, and never overwrites a shelf row that exists meanwhile", async () => {
    await wantRow(1);
    await setNotInterested(db, "a", { tmdbId: 1 });
    // another user's undo does nothing to a's mark
    expect(await undoNotInterested(db, "b", { tmdbId: 1 })).toEqual({ restored: false });
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(true);
    // a double click on the mark keeps the saved values
    await setNotInterested(db, "a", { tmdbId: 1 });
    expect(await niRow("a", 1)).toMatchObject({ hadShelf: true, prevAvailableAtAdd: true });
    // the title got a (watched) row in another tab: Undo removes the mark and leaves it alone
    await db.insert(s.userTitles).values({ userId: "a", tmdbId: 1, status: "watched" });
    expect(await undoNotInterested(db, "a", { tmdbId: 1 })).toEqual({ restored: false });
    expect((await shelf("a", 1)).status).toBe("watched");
    expect(await undoNotInterested(db, "a", { tmdbId: 1 })).toEqual({ restored: false }); // nothing left to undo
  });

  it("the Library's Undo (clearNotInterested) still just removes the mark", async () => {
    await wantRow(1);
    await setNotInterested(db, "a", { tmdbId: 1 });
    await clearNotInterested(db, "a", { tmdbId: 1 });
    expect(await niRow("a", 1)).toBeUndefined();
    expect(await shelf("a", 1)).toBeUndefined();
  });

  it("friends' feed: nothing is announced while it is marked, and Undo does not re-announce 'wants to watch' with a new time", async () => {
    await db.insert(s.friendships).values({ requesterId: "a", addresseeId: "b", status: "accepted" });
    // b put it on Want to watch 5 days ago, in the 30-day window
    const then = new Date(Date.now() - 5 * 86_400_000);
    await db.insert(s.userTitles).values({ userId: "b", tmdbId: 1, status: "want_to_watch", addedAt: then, statusChangedAt: then });
    const feed = async () => (await getActivity(db, "a")).items.filter((i) => i.who.handle === "b_user");
    expect((await feed()).map((i) => i.at.getTime())).toEqual([then.getTime()]);
    // b: Not interested, then Undo
    await setNotInterested(db, "b", { tmdbId: 1 });
    expect(await feed()).toEqual([]);
    await undoNotInterested(db, "b", { tmdbId: 1 });
    expect((await feed()).map((i) => i.at.getTime())).toEqual([then.getTime()]); // same event time: not at the top, not new
    // the old path would have announced it as new
    await setNotInterested(db, "b", { tmdbId: 1 });
    await setStatus(db, "b", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    expect((await feed())[0].at.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });
});

describe("transactions", () => {
  /** A db whose transactions throw on `op` ("insert" / "delete") against the Not interested table, after everything before it ran. */
  const failing = (op: "insert" | "delete") =>
    new Proxy(db, {
      get(target, key) {
        const v = Reflect.get(target, key);
        if (key !== "transaction") return typeof v === "function" ? v.bind(target) : v;
        return (fn: (tx: unknown) => Promise<unknown>) =>
          target.transaction((tx) =>
            fn(
              new Proxy(tx, {
                get(t, k) {
                  const w = Reflect.get(t, k);
                  if (k === op) return (table: unknown) => (table === s.userNotInterested ? (() => { throw new Error("boom"); })() : (w as (x: unknown) => unknown).call(t, table));
                  return typeof w === "function" ? w.bind(t) : w;
                },
              }),
            ),
          );
      },
    }) as typeof db;

  it("setNotInterested: if the insert fails the Want to watch row is not deleted", async () => {
    await wantRow(1);
    await expect(setNotInterested(failing("insert"), "a", { tmdbId: 1 })).rejects.toThrow("boom");
    expect((await shelf("a", 1))?.status).toBe("want_to_watch");
    expect(await niRow("a", 1)).toBeUndefined();
  });

  it("setStatus: an unknown title doesn't clear Not interested; a good write does", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 });
    await db.insert(s.userNotInterested).values({ userId: "a", tmdbId: 777 }); // a mark for a title we don't hold
    await expect(setStatus(db, "a", { tmdbId: 777, status: "want_to_watch" }, noFetch)).rejects.toThrow("Movie not found");
    expect(await isNotInterested(db, "a", "movie", 777)).toBe(true);
    expect(await shelf("a", 777)).toBeUndefined();
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(false);
    expect((await shelf("a", 1)).status).toBe("want_to_watch");
  });

  it("setStatus: if clearing Not interested fails, the shelf write rolls back", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 });
    await expect(setStatus(failing("delete"), "a", { tmdbId: 1, status: "want_to_watch" }, noFetch)).rejects.toThrow("boom");
    expect(await shelf("a", 1)).toBeUndefined();
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(true);
  });
});

describe("limits and discovery gaps", () => {
  it("NOT_INTERESTED_MAX: a new title is refused at the cap, an already marked one is not, and Undo frees a slot", async () => {
    await db.execute(sql`insert into user_not_interested (user_id, media_type, tmdb_id) select 'a', 'movie', g + 100000 from generate_series(1, ${NOT_INTERESTED_MAX}) g`);
    await expect(setNotInterested(db, "a", { tmdbId: 1 })).rejects.toThrow(/too many/i);
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(false);
    await setNotInterested(db, "b", { tmdbId: 1 }); // another user is not capped
    // re-marking one that is already there is fine at the cap
    await db.insert(s.movies).values({ tmdbId: 100001, title: "Cap", sortTitle: "cap" });
    await expect(setNotInterested(db, "a", { tmdbId: 100001 })).resolves.toEqual({ removedFromWant: false });
    await undoNotInterested(db, "a", { tmdbId: 100001 });
    await expect(setNotInterested(db, "a", { tmdbId: 1 })).resolves.toEqual({ removedFromWant: false });
  });

  it("At Home → Coming soon (when=soon) leaves out the user's titles, and only theirs", async () => {
    const future = addDays(todayUS(), 30);
    for (const id of [11, 12]) {
      await db.insert(s.movies).values({ tmdbId: id, title: `Soon ${id}`, sortTitle: `soon ${id}`, isListed: false, isAvailable: false, upcomingHomeDate: future, originalLanguage: "en" });
    }
    const ids = async (userId?: string) => (await queryMovies(db, mf({ when: "soon" }), { country: "US", limit: 100, scope: "home", userId })).items.map((m) => m.tmdbId).sort((x, y) => x - y);
    expect(await ids()).toEqual([11, 12]);
    await setNotInterested(db, "a", { tmdbId: 11 });
    expect(await ids("a")).toEqual([12]);
    expect(await ids("b")).toEqual([11, 12]);
    expect(await ids()).toEqual([11, 12]);
  });
});
