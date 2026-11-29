import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { countPrunableNotifications, deleteMovieIfUnneeded, deleteShowIfUnneeded, NOTIFICATION_READ_MAX_AGE_DAYS, pruneReadNotifications, retentionBacklog, retentionCutoff, runTmdbRetention, staleCollections, staleMovies, staleSeasonCaches, staleShows, TMDB_MAX_AGE_DAYS } from "./retention";
import type { SyncDb } from "./run";

const { movies, shows, collections, showSeasons, showEpisodes, userTitles, listItems, lists, notifications, userEpisodeWatches, titleNotify, syncState } = schema;
const DAY = 86_400_000;
const now = new Date("2027-06-01T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const OLD = ago(TMDB_MAX_AGE_DAYS + 10);
const FRESH = ago(TMDB_MAX_AGE_DAYS - 10);

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("retention");
});
beforeEach(async () => {
  for (const t of [notifications, userEpisodeWatches, titleNotify, userTitles, listItems, lists, showEpisodes, showSeasons, syncState, shows, movies, collections, schema.user]) await db.delete(t);
  await mkUser(db, "a");
});

const mkMovie = (id: number, over: Partial<typeof movies.$inferInsert> = {}) =>
  db.insert(movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, overview: "from TMDB", posterPath: "/p.jpg", detailsFetchedAt: OLD, createdAt: OLD, ...over });
const shelve = (tmdbId: number, mediaType: "movie" | "tv" = "movie") => db.insert(userTitles).values({ userId: "a", mediaType, tmdbId, status: "watched" });
const ids = (rows: { id: number }[]) => rows.map((r) => r.id);

/** A fake syncMovie: marks the row as read now (what the real one does on success). */
const syncOk = vi.fn(async (d: SyncDb, id: number) => void (await d.update(movies).set({ detailsFetchedAt: new Date(now.getTime() + 1000) }).where(eq(movies.tmdbId, id))));
/** A fake 404: like the real syncMovie it hides the row and nothing else. */
const sync404 = vi.fn(async (d: SyncDb, id: number) => void (await d.update(movies).set({ isListed: false, isAvailable: false }).where(eq(movies.tmdbId, id))));
const showOk = vi.fn(async (d: SyncDb, id: number) => void (await d.update(shows).set({ detailsFetchedAt: new Date(now.getTime() + 1000) }).where(eq(shows.tmdbId, id))));
const show404 = vi.fn(async () => {});
const run = (over: Partial<Parameters<typeof runTmdbRetention>[1]> = {}) =>
  runTmdbRetention(db, { deadline: Date.now() + 60_000, now, syncMovie: syncOk, syncShow: showOk, refreshSeasons: async () => "fetched", ...over });

describe("selection: what is over the limit, and refresh or delete", () => {
  it("the limit is 150 days, a month under TMDB's 6", () => {
    expect(TMDB_MAX_AGE_DAYS).toBe(150);
    expect(retentionCutoff(now).getTime()).toBe(now.getTime() - 150 * DAY);
  });

  it("only rows older than the limit are selected, oldest first", async () => {
    await mkMovie(1, { detailsFetchedAt: ago(200) });
    await mkMovie(2, { detailsFetchedAt: ago(400) });
    await mkMovie(3, { detailsFetchedAt: FRESH });
    await mkMovie(4, { detailsFetchedAt: ago(151) });
    await mkMovie(5, { detailsFetchedAt: ago(149) });
    expect(ids(await staleMovies(db, now))).toEqual([2, 1, 4]);
    expect(ids(await staleMovies(db, now, 2))).toEqual([2, 1]); // at most `limit` per run
  });

  it("a movie with no details timestamp is aged by when its row was created", async () => {
    await mkMovie(1, { detailsFetchedAt: null, createdAt: OLD });
    await mkMovie(2, { detailsFetchedAt: null, createdAt: FRESH });
    expect(ids(await staleMovies(db, now))).toEqual([1]);
  });

  it("movies: unlisted and unneeded → delete; listed, in theaters, announced or referenced → refresh", async () => {
    const listItem = async (id: number) => {
      const [l] = await db.insert(lists).values({ slug: `l${id}`, ownerId: "a", name: "L", shareToken: `t${id}` }).returning();
      await db.insert(listItems).values({ listId: l.id, tmdbId: id, position: 1 });
    };
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9]) await mkMovie(id);
    await db.update(movies).set({ isListed: true }).where(eq(movies.tmdbId, 2));
    await db.update(movies).set({ inTheaters: true }).where(eq(movies.tmdbId, 3));
    await db.update(movies).set({ upcomingHomeDate: "2027-07-01" }).where(eq(movies.tmdbId, 4));
    await shelve(5);
    await listItem(6);
    await db.insert(notifications).values({ userId: "a", type: "now_streaming", mediaType: "movie", tmdbId: 7, payload: { title: "x", posterPath: null } });
    await shelve(8, "tv"); // a SHOW with the same id is not a reason to keep the MOVIE
    await db.insert(schema.userNotInterested).values({ userId: "a", mediaType: "movie", tmdbId: 9 }); // "Not interested" is listed in Library: keep it
    const act = Object.fromEntries((await staleMovies(db, now)).map((r) => [r.id, r.action]));
    expect(act).toEqual({ 1: "delete", 2: "refresh", 3: "refresh", 4: "refresh", 5: "refresh", 6: "refresh", 7: "refresh", 8: "delete", 9: "refresh" });
  });

  it("shows: listed, shelved, listed in a list, on a notification, watched, or with a notification choice are kept; the rest is deleted", async () => {
    for (const id of [1, 2, 3, 4, 5, 6]) await mkShow(db, id, { detailsFetchedAt: OLD, createdAt: OLD, isListed: false });
    await mkShow(db, 7, { detailsFetchedAt: OLD, createdAt: OLD, isListed: true });
    await mkShow(db, 8, { detailsFetchedAt: FRESH, createdAt: OLD });
    await shelve(2, "tv");
    await db.insert(userEpisodeWatches).values({ userId: "a", showId: 3, seasonNumber: 1, episodeNumber: 1 });
    await db.insert(titleNotify).values({ userId: "a", mediaType: "tv", tmdbId: 4, mode: "all" });
    await db.insert(notifications).values({ userId: "a", type: "tv_season_announced", mediaType: "tv", tmdbId: 5, payload: { showName: "S", posterPath: null, season: 2, date: "2027-01-01", episodes: null } });
    await shelve(6); // a MOVIE shelf row doesn't keep show 6
    await mkShow(db, 9, { detailsFetchedAt: OLD, createdAt: OLD, isListed: false });
    await db.insert(schema.userNotInterested).values({ userId: "a", mediaType: "tv", tmdbId: 9 });
    const act = Object.fromEntries((await staleShows(db, now)).map((r) => [r.id, r.action]));
    expect(act).toEqual({ 1: "delete", 2: "refresh", 3: "refresh", 4: "refresh", 5: "refresh", 6: "delete", 7: "refresh", 9: "refresh" });
  });

  it("collections: refreshed while one of our movies belongs to it, deleted otherwise; fresh ones left alone", async () => {
    await db.insert(collections).values([
      { id: 10, name: "Kept", parts: [], fetchedAt: OLD },
      { id: 11, name: "Orphan", parts: [], fetchedAt: OLD },
      { id: 12, name: "Fresh", parts: [], fetchedAt: FRESH },
    ]);
    await mkMovie(1, { collectionId: 10, detailsFetchedAt: FRESH });
    expect(await staleCollections(db, now)).toEqual([expect.objectContaining({ id: 10, action: "refresh" }), expect.objectContaining({ id: 11, action: "delete" })]);
  });

  it("season caches: stale when the list or a season's episodes weren't read since the cutoff; tracked → refresh, untracked → delete", async () => {
    await mkShow(db, 1);
    await mkShow(db, 2);
    await mkShow(db, 3);
    await seedSeasons(db, 1, { 1: ["2026-01-01"] }, OLD);
    await seedSeasons(db, 2, { 1: ["2026-01-01"] }, OLD);
    await seedSeasons(db, 3, { 1: ["2026-01-01"] }, FRESH);
    await shelve(1, "tv");
    expect(await staleSeasonCaches(db, now)).toEqual([expect.objectContaining({ id: 1, action: "refresh" }), expect.objectContaining({ id: 2, action: "delete" })]);
    // The list was re-read, but one season's episodes were not.
    await db.update(showSeasons).set({ checkedAt: FRESH }).where(eq(showSeasons.showId, 1));
    expect(ids(await staleSeasonCaches(db, now))).toContain(1);
    await db.update(showSeasons).set({ fetchedAt: FRESH }).where(eq(showSeasons.showId, 1));
    expect(ids(await staleSeasonCaches(db, now))).not.toContain(1);
  });

  it("backlog counts per kind and action", async () => {
    await mkMovie(1);
    await mkMovie(2, { isListed: true });
    await mkMovie(3, { detailsFetchedAt: FRESH });
    await mkShow(db, 1, { detailsFetchedAt: OLD, createdAt: OLD });
    expect(await retentionBacklog(db, now)).toEqual({
      movies: { refresh: 1, delete: 1 },
      shows: { refresh: 0, delete: 1 },
      collections: { refresh: 0, delete: 0 },
      seasonCaches: { refresh: 0, delete: 0 },
    });
  });
});

describe("runTmdbRetention", () => {
  beforeEach(() => {
    for (const f of [syncOk, sync404, showOk, show404]) f.mockClear();
  });

  it("refreshes what is needed, deletes the rest (with its genre / availability / rating rows), leaves fresh rows alone", async () => {
    await mkMovie(1);
    await mkMovie(2, { isListed: true });
    await mkMovie(3, { detailsFetchedAt: FRESH });
    await db.insert(schema.ratings).values({ movieId: 1, rtCritic: 90 });
    const r = await run();
    expect(r.movies).toEqual({ refreshed: 1, deleted: 1, cleared: 0, failed: 0 });
    expect(syncOk).toHaveBeenCalledTimes(1);
    expect(syncOk).toHaveBeenCalledWith(db, 2);
    expect((await db.select({ id: movies.tmdbId }).from(movies)).map((m) => m.id).sort()).toEqual([2, 3]);
    expect(await db.select().from(schema.ratings)).toHaveLength(0); // cascaded with the movie
    expect(r.remaining).toBe(0);
  });

  it("never deletes a row somebody needs: a shelved movie TMDB has dropped keeps its title and loses TMDB's text and artwork", async () => {
    await mkMovie(1, { overview: "x", posterPath: "/p.jpg", backdropPath: "/b.jpg", trailerKey: "abc", posterColor: "#112233" });
    await shelve(1);
    const r = await run({ syncMovie: sync404 });
    expect(r.movies).toEqual({ refreshed: 0, deleted: 0, cleared: 1, failed: 0 });
    const [m] = await db.select().from(movies).where(eq(movies.tmdbId, 1));
    expect(m).toMatchObject({ title: "Movie 1", overview: null, posterPath: null, backdropPath: null, trailerKey: null, posterColor: null });
    expect(m.detailsFetchedAt!.getTime()).toBe(now.getTime()); // not selected again until it is old again
    expect((await db.select().from(userTitles)).length).toBe(1);
    expect((await run({ syncMovie: sync404 })).movies).toEqual({ refreshed: 0, deleted: 0, cleared: 0, failed: 0 });
  });

  it("a movie TMDB no longer has and nobody needs is deleted (even when it looked listed)", async () => {
    await mkMovie(1, { isListed: true });
    const r = await run({ syncMovie: sync404 });
    expect(r.movies).toEqual({ refreshed: 0, deleted: 1, cleared: 0, failed: 0 });
    expect(await db.select().from(movies)).toHaveLength(0);
  });

  it("the delete itself re-checks: a movie that got a shelf row after it was selected, or was refreshed meanwhile, is not deleted", async () => {
    await mkMovie(1);
    await mkMovie(2);
    await mkMovie(3);
    await shelve(1);
    await db.update(movies).set({ detailsFetchedAt: FRESH }).where(eq(movies.tmdbId, 2));
    expect(await deleteMovieIfUnneeded(db, 1, now)).toBe(false);
    expect(await deleteMovieIfUnneeded(db, 2, now)).toBe(false);
    expect(await deleteMovieIfUnneeded(db, 3, now)).toBe(true);
    await mkShow(db, 5, { detailsFetchedAt: OLD, createdAt: OLD });
    await db.insert(userEpisodeWatches).values({ userId: "a", showId: 5, seasonNumber: 1, episodeNumber: 1 });
    expect(await deleteShowIfUnneeded(db, 5, now)).toBe(false);
  });

  it("shows: refresh / delete / clear, and a show with watches is never deleted", async () => {
    await mkShow(db, 1, { detailsFetchedAt: OLD, createdAt: OLD, isListed: true, overview: "x" });
    await mkShow(db, 2, { detailsFetchedAt: OLD, createdAt: OLD });
    await mkShow(db, 3, { detailsFetchedAt: OLD, createdAt: OLD, overview: "x", tagline: "t", posterPath: "/p.jpg" });
    await db.insert(userEpisodeWatches).values({ userId: "a", showId: 3, seasonNumber: 1, episodeNumber: 1 });
    const r = await run({ syncShow: async (d, id) => (id === 3 ? show404() : showOk(d, id)) });
    expect(r.shows).toEqual({ refreshed: 1, deleted: 1, cleared: 1, failed: 0 });
    const [s3] = await db.select().from(shows).where(eq(shows.tmdbId, 3));
    expect(s3).toMatchObject({ name: "Show 3", overview: null, tagline: null, posterPath: null });
    expect((await db.select({ id: shows.tmdbId }).from(shows)).map((s) => s.id).sort()).toEqual([1, 3]);
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(1);
  });

  it("a failing refresh is counted and left for the next run; the others go on", async () => {
    await mkMovie(1, { isListed: true });
    await mkMovie(2, { isListed: true });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await run({ syncMovie: async (d, id) => (id === 1 ? Promise.reject(new Error("TMDB 500")) : syncOk(d, id)) });
    err.mockRestore();
    expect(r.movies).toMatchObject({ refreshed: 1, failed: 1 });
    expect(ids(await staleMovies(db, now))).toEqual([1]);
    expect(r.remaining).toBe(1);
  });

  it("a refresh that silently changed nothing on a still-listed movie is a failure to retry, never a clear", async () => {
    await mkMovie(1, { isListed: true, overview: "keep me" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await run({ syncMovie: async () => {} });
    err.mockRestore();
    expect(r.movies).toEqual({ refreshed: 0, deleted: 0, cleared: 0, failed: 1 });
    expect((await db.select().from(movies))[0].overview).toBe("keep me");
  });

  it("limit per run and the deadline bound the work; the rest is left, oldest first, for the next run", async () => {
    for (const id of [1, 2, 3, 4, 5]) await mkMovie(id, { isListed: true, detailsFetchedAt: ago(200 + id) });
    const r = await run({ limit: 2, concurrency: 1 });
    expect(r.movies.refreshed).toBe(2);
    expect(syncOk.mock.calls.map((c) => c[1])).toEqual([5, 4]); // the oldest two
    expect(r.remaining).toBe(3);
    syncOk.mockClear();
    const late = await run({ deadline: Date.now() - 1 });
    expect(syncOk).not.toHaveBeenCalled();
    expect(late.movies.refreshed).toBe(0);
  });

  it("collections: refreshed, deleted when orphaned, forgotten when TMDB 404s (its movies keep working)", async () => {
    await db.insert(collections).values([
      { id: 10, name: "Kept", parts: [], fetchedAt: OLD },
      { id: 11, name: "Orphan", parts: [], fetchedAt: OLD },
      { id: 12, name: "Gone", parts: [], fetchedAt: OLD },
    ]);
    await mkMovie(1, { collectionId: 10, detailsFetchedAt: FRESH });
    await mkMovie(2, { collectionId: 12, detailsFetchedAt: FRESH });
    const fetchCollection = vi.fn(async (d: SyncDb, id: number) => {
      if (id === 12) return null;
      const [row] = await d.update(collections).set({ fetchedAt: now }).where(eq(collections.id, id)).returning();
      return row;
    });
    const r = await run({ fetchCollection });
    expect(r.collections).toEqual({ refreshed: 1, deleted: 2, cleared: 0, failed: 0 });
    expect((await db.select({ id: collections.id }).from(collections)).map((c) => c.id)).toEqual([10]);
    expect((await db.select({ c: movies.collectionId }).from(movies).where(eq(movies.tmdbId, 2)))[0].c).toBeNull();
  });

  it("season caches: untracked dropped (watches stay), tracked refreshed, a tracked show TMDB lost is dropped too", async () => {
    for (const id of [1, 2, 3]) await mkShow(db, id, { detailsFetchedAt: FRESH, createdAt: FRESH });
    for (const id of [1, 2, 3]) await seedSeasons(db, id, { 1: ["2026-01-01", "2026-01-08"] }, OLD);
    await shelve(2, "tv");
    await shelve(3, "tv");
    await db.insert(userEpisodeWatches).values({ userId: "a", showId: 3, seasonNumber: 1, episodeNumber: 1 });
    const refreshSeasons = vi.fn(async (_d: SyncDb, id: number) => (id === 2 ? "fetched" : "missing") as "fetched" | "missing");
    const r = await run({ refreshSeasons });
    expect(r.seasonCaches).toEqual({ refreshed: 1, deleted: 2, cleared: 0, failed: 0 });
    expect(refreshSeasons).toHaveBeenCalledWith(db, 2, { now, force: true });
    expect(refreshSeasons).not.toHaveBeenCalledWith(db, 1, expect.anything());
    expect((await db.select().from(showEpisodes).where(eq(showEpisodes.showId, 1)))).toHaveLength(0);
    expect((await db.select().from(showSeasons).where(eq(showSeasons.showId, 3)))).toHaveLength(0);
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(1);
  });

  it("an empty database is a no-op", async () => {
    const r = await run();
    expect(r).toMatchObject({ movies: { refreshed: 0, deleted: 0 }, shows: { refreshed: 0 }, remaining: 0 });
  });
});

describe("notifications are references", () => {
  it("a title named only inside a friends' reviews bundle is kept (refreshed), not deleted", async () => {
    for (const id of [1, 2, 3]) await mkMovie(id);
    for (const id of [1, 2, 3]) await mkShow(db, id, { detailsFetchedAt: OLD, createdAt: OLD, isListed: false });
    const entry = (kind: string, tmdbId: number) => ({ userId: "a", kind, tmdbId, season: null, episode: null, rating: null, at: now.toISOString() });
    await db.insert(notifications).values({ userId: "a", type: "friend_review", mediaType: "movie", tmdbId: 0, dedupeKey: "2027-05-30", payload: { entries: [entry("movie", 1), entry("episode", 2)] as never } });
    expect(Object.fromEntries((await staleMovies(db, now)).map((r) => [r.id, r.action]))).toEqual({ 1: "refresh", 2: "delete", 3: "delete" });
    expect(Object.fromEntries((await staleShows(db, now)).map((r) => [r.id, r.action]))).toEqual({ 1: "delete", 2: "refresh", 3: "delete" });
  });
});

describe("pruneReadNotifications: read notifications older than 90 days go, unread ones stay", () => {
  const mk = (over: Partial<typeof notifications.$inferInsert>) => db.insert(notifications).values({ userId: "a", type: "friend_request", mediaType: "movie", tmdbId: null, payload: { userId: "x", name: "X", image: null }, ...over });
  const left = async () => (await db.select({ id: notifications.dedupeKey }).from(notifications)).map((r) => r.id).sort();

  it("deletes only READ rows last changed AND read over 90 days ago", async () => {
    const old = ago(NOTIFICATION_READ_MAX_AGE_DAYS + 1);
    const recent = ago(NOTIFICATION_READ_MAX_AGE_DAYS - 1);
    await mk({ dedupeKey: "read-old", createdAt: old, readAt: old });
    await mk({ dedupeKey: "old-but-read-lately", createdAt: old, readAt: ago(10) }); // read 10 days ago: it gets its 90 days from then
    await mk({ dedupeKey: "unread-old", createdAt: old, readAt: null }); // unread stays until it is seen, however old
    await mk({ dedupeKey: "read-recent", createdAt: recent, readAt: ago(1) });
    await mk({ dedupeKey: "read-old-pending-push", createdAt: old, readAt: ago(5), pushPendingAt: ago(100) }).then(() => db.update(notifications).set({ readAt: old }).where(eq(notifications.dedupeKey, "read-old-pending-push"))); // outbox columns are on the row: nothing else to clean
    // a bundle that grew (createdAt moved to now, marked unread again) is not old any more
    await mk({ dedupeKey: "bundle-grew", type: "friend_review", createdAt: now, readAt: null, payload: { entries: [] } });
    expect(await countPrunableNotifications(db, now)).toBe(2);
    expect(await pruneReadNotifications(db, now)).toBe(2);
    expect(await left()).toEqual(["bundle-grew", "old-but-read-lately", "read-recent", "unread-old"]);
    expect(await pruneReadNotifications(db, now)).toBe(0); // idempotent
  });

  it("works through a large backlog in batches", async () => {
    const old = ago(200);
    await db.insert(notifications).values(Array.from({ length: 5200 }, (_, i) => ({ userId: "a", type: "friend_accepted" as const, mediaType: "movie" as const, tmdbId: null, dedupeKey: `k${i}`, payload: { userId: "x", name: "X", image: null }, createdAt: old, readAt: old })));
    expect(await pruneReadNotifications(db, now, 1)).toBe(5000); // one batch per statement
    expect(await pruneReadNotifications(db, now)).toBe(200);
  });

  it("a season announcement stays (it is the 'already told' marker) until the premiere date has passed", async () => {
    await mkShow(db, 5, { detailsFetchedAt: FRESH, createdAt: OLD });
    const old = ago(120);
    const row = (key: string, date: string) => ({ userId: "a", type: "tv_season_announced" as const, mediaType: "tv" as const, tmdbId: 5, dedupeKey: key, createdAt: old, readAt: ago(100), payload: { season: Number(key.slice(1)), date, episodes: null } });
    await db.insert(notifications).values([row("S2", "2027-05-01"), row("S3", "2027-09-01"), row("S4", "2027-05-02")]); // S2 aired; S3 is ahead; S4's payload date passed but TMDB moved it later
    await db.insert(showSeasons).values({ showId: 5, seasonNumber: 4, airDate: "2027-10-01", firstSeenAt: old, checkedAt: now } as never);
    expect(await pruneReadNotifications(db, now)).toBe(1);
    expect(await left()).toEqual(["S3", "S4"]);
  });
});

