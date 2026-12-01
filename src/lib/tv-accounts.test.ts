import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { ZodError } from "zod";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { addItems, getListEntries, getListView, listsWithMovie, moveItem, myLists, pickerLists, removeItem, setNote, createList, updateList, watchedAmong, type EnsureMovie } from "./lists";
import { listUnit, unitLabel } from "./list-view";
import { hydrateActivity, loadActivity } from "./activity";
import { getTitle, getTitleStates, removeTitle, setRating, setReview, setStatus, shelfCounts } from "./titles";
import { rateInput, removeInput, reviewInput, setStatusInput } from "./validation";
import { dueWatchlistMovies, notifyNowStreaming } from "../sync/watchlist";
import { keyStates, fromTitleKey, titleKey } from "./title-key";
import { isShelfFor, shelfFromSlug, shelvesFor, SHELF_LABEL } from "./shelves";
import type { SyncDb } from "../sync/run";

const { movies, shows, user, userSettings, userTitles, notifications, lists } = schema;
const T = { minCritics: 0, minAudience: 0, minVotes: 0 };

describe("TV accounts: shelves, ratings, reviews, lists (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-tvacc-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });
  const addShow = (id: number, over: Partial<typeof shows.$inferInsert> = {}) =>
    db.insert(shows).values({ tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, isListed: true, isAvailable: true, status: "Returning Series", firstAirDate: "2020-01-01", ...over }).onConflictDoNothing();
  const fetchTitle = vi.fn(async (id: number, mt: "movie" | "tv") => {
    if (mt === "tv" && id === 900) await addShow(900, { isAvailable: false });
  });

  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(userTitles);
    await db.delete(lists);
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of ["a", "b"]) {
      await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    // Movie 5 and show 5 share an id on purpose: the two id spaces never mix.
    await db.insert(movies).values({ tmdbId: 5, title: "Movie 5", sortTitle: "movie 5", isAvailable: true }).onConflictDoNothing();
    await addShow(5);
    await addShow(6, { isAvailable: false });
    fetchTitle.mockClear();
  });

  describe("shelves", () => {
    it("TV has four shelves (Stopped watching), movies keep three", () => {
      expect(shelvesFor("tv")).toEqual(["want_to_watch", "watching", "watched", "stopped"]);
      expect(shelvesFor("movie")).toEqual(["want_to_watch", "watching", "watched"]);
      expect(SHELF_LABEL.stopped).toBe("Stopped watching");
      expect(isShelfFor("movie", "stopped")).toBe(false);
      expect(shelfFromSlug("stopped", "tv")).toBe("stopped");
      expect(shelfFromSlug("stopped", "movie")).toBe("want_to_watch");
    });

    it("a show goes on any TV shelf, a movie refuses 'stopped' (validation and the database)", async () => {
      await setStatus(db, "a", { tmdbId: 5, mediaType: "tv", status: "stopped" }, fetchTitle);
      expect(await getTitle(db, "a", 5, "tv")).toMatchObject({ status: "stopped" });
      expect(await getTitle(db, "a", 5)).toBeNull(); // the movie with the same id is untouched
      expect(() => setStatusInput.parse({ tmdbId: 5, status: "stopped" })).toThrow(ZodError);
      expect(() => setStatusInput.parse({ tmdbId: 5, mediaType: "movie", status: "stopped" })).toThrow(ZodError);
      expect(setStatusInput.parse({ tmdbId: 5, mediaType: "tv", status: "stopped" }).status).toBe("stopped");
      // Even a write that skips validation can't put a movie on it.
      await expect(db.insert(userTitles).values({ userId: "a", mediaType: "movie", tmdbId: 5, status: "stopped" })).rejects.toThrow();
    });

    it("movie and show with the same id are separate rows; counts and states are per media type", async () => {
      await setStatus(db, "a", { tmdbId: 5, status: "watched" }, fetchTitle);
      await setStatus(db, "a", { tmdbId: 5, mediaType: "tv", status: "watching" }, fetchTitle);
      expect(await db.select().from(userTitles)).toHaveLength(2);
      expect(await shelfCounts(db, "a")).toEqual({ want_to_watch: 0, watching: 0, watched: 1, stopped: 0 });
      expect(await shelfCounts(db, "a", "tv")).toEqual({ want_to_watch: 0, watching: 1, watched: 0, stopped: 0 });
      expect(await getTitleStates(db, "a")).toEqual({ 5: { status: "watched", rating: null, hasReview: false } });
      expect(await getTitleStates(db, "a", undefined, "tv")).toEqual({ 5: { status: "watching", rating: null, hasReview: false } });
      await removeTitle(db, "a", { tmdbId: 5, mediaType: "tv" });
      expect(await getTitle(db, "a", 5)).toMatchObject({ status: "watched" });
    });

    it("shelving a show we don't know fetches it first; an unknown show fails; one user can't touch another's", async () => {
      await setStatus(db, "a", { tmdbId: 900, mediaType: "tv", status: "want_to_watch" }, fetchTitle);
      expect(fetchTitle).toHaveBeenCalledWith(900, "tv");
      const [r] = await db.select().from(userTitles).where(eq(userTitles.tmdbId, 900));
      expect(r).toMatchObject({ mediaType: "tv", availableAtAdd: false });
      await expect(setStatus(db, "a", { tmdbId: 901, mediaType: "tv", status: "want_to_watch" }, fetchTitle)).rejects.toThrow(/Show not found/);
      expect(await getTitle(db, "b", 900, "tv")).toBeNull();
    });

    it("rating and reviewing a show (not shelved) puts it on Watched; text is cleaned; clearing works", async () => {
      await setRating(db, "a", { tmdbId: 5, mediaType: "tv", rating: 17 }, fetchTitle);
      expect(await getTitle(db, "a", 5, "tv")).toMatchObject({ status: "watched", rating: 17 });
      await setReview(db, "a", { tmdbId: 6, mediaType: "tv", text: "  Great\u202E show\u0000  ", visibility: "private" }, fetchTitle);
      expect(await getTitle(db, "a", 6, "tv")).toMatchObject({ status: "watched", review: "Great show", reviewVisibility: "private" });
      await setRating(db, "a", { tmdbId: 5, mediaType: "tv", rating: null }, fetchTitle);
      expect((await getTitle(db, "a", 5, "tv"))?.rating).toBeNull();
      expect(() => rateInput.parse({ tmdbId: 5, mediaType: "tv", rating: 21 })).toThrow(ZodError);
      expect(() => reviewInput.parse({ tmdbId: 5, mediaType: "series", text: "x" })).toThrow(ZodError);
      expect(() => removeInput.parse({ tmdbId: 5, mediaType: "tv" })).not.toThrow();
    });

    it("the TV shelf lists shows (newest move first) with the show card data", async () => {
      await setStatus(db, "a", { tmdbId: 5, mediaType: "tv", status: "stopped" }, fetchTitle, new Date("2026-01-01"));
      await setStatus(db, "a", { tmdbId: 6, mediaType: "tv", status: "stopped" }, fetchTitle, new Date("2026-02-01"));
      await setStatus(db, "a", { tmdbId: 900, mediaType: "tv", status: "watching" }, fetchTitle);
      const shelf = async (u: string, s: string) => await hydrateActivity(db, (await loadActivity(db, u, u, T, { country: "US" })).filter((e) => e.mediaType === "tv" && e.status === s), T, "US");
      expect((await shelf("a", "stopped")).map((e) => [e.show!.tmdbId, e.show!.name])).toEqual([[6, "Show 6"], [5, "Show 5"]]);
      expect((await shelf("a", "watching")).map((e) => e.show!.tmdbId)).toEqual([900]);
      expect(await shelf("b", "stopped")).toEqual([]);
    });

    it("title keys: a show is the negative of its id, and round-trips", () => {
      expect(titleKey("tv", 5)).toBe(-5);
      expect(titleKey("movie", 5)).toBe(5);
      expect(titleKey(undefined, 5)).toBe(5);
      expect(fromTitleKey(-5)).toEqual({ tmdbId: 5, mediaType: "tv" });
      expect(fromTitleKey(5)).toEqual({ tmdbId: 5, mediaType: "movie" });
      expect(keyStates({ 5: 1 }, "tv")).toEqual({ [-5]: 1 });
      expect(keyStates({ 5: 1 }, "movie")).toEqual({ 5: 1 });
    });
  });

  describe("no notifications for TV (the watchlist step ignores tv rows)", () => {
    it("a show on Want to watch that becomes available is never announced or re-checked", async () => {
      await setStatus(db, "a", { tmdbId: 6, mediaType: "tv", status: "want_to_watch" }, fetchTitle); // not available when saved
      await db.update(shows).set({ isAvailable: true }).where(eq(shows.tmdbId, 6));
      expect(await dueWatchlistMovies(db as SyncDb)).toEqual([]);
      expect(await notifyNowStreaming(db as SyncDb)).toBe(0);
      expect(await db.select().from(notifications)).toHaveLength(0);
      const [r] = await db.select().from(userTitles).where(and(eq(userTitles.userId, "a"), eq(userTitles.mediaType, "tv")));
      expect(r.notifiedAt).toBeNull();
    });
  });

  describe("lists with shows", () => {
    const ensure: EnsureMovie = vi.fn(async (id, mt) => (mt === "tv" && id === 404 ? "missing" : "ok"));
    async function mk(over: Record<string, unknown> = {}) {
      const { slug } = await createList(db, "a", { name: "Mixed", ...over });
      return slug;
    }

    it("a list holds a movie and a show with the same id; entries carry the show card data", async () => {
      const slug = await mk();
      await addItems(db, "a", { slug, tmdbIds: [5] }, ensure);
      await addItems(db, "a", { slug, tmdbIds: [5], mediaType: "tv" }, ensure);
      const entries = await getListEntries(db, slug, "a", T, "US");
      expect(entries.map((e) => [e.mediaType, e.tmdbId, e.key])).toEqual([["movie", 5, 5], ["tv", 5, -5]]);
      expect(entries[1].show?.name).toBe("Show 5");
      expect(entries[1].movie.title).toBe("Show 5"); // movie-shaped twin for sorting / filtering
      expect(entries[0].show).toBeUndefined();
      expect(ensure).toHaveBeenCalledWith(5, "tv");
    });

    it("unknown or adult shows are refused before anything is written; the movie rules are unchanged", async () => {
      const slug = await mk();
      await expect(addItems(db, "a", { slug, tmdbIds: [404], mediaType: "tv" }, ensure)).rejects.toThrow(/couldn’t find that show/);
      await addShow(7, { adult: true });
      await expect(addItems(db, "a", { slug, tmdbIds: [7], mediaType: "tv" }, ensure)).rejects.toThrow(/couldn’t find that show/);
      await expect(addItems(db, "a", { slug, tmdbIds: [99] }, ensure)).rejects.toThrow(/couldn’t find that movie/);
      expect(await getListEntries(db, slug, "a", T, "US")).toEqual([]);
    });

    it("note, move and remove address an item by media type + id", async () => {
      const slug = await mk({ ranked: true });
      await addItems(db, "a", { slug, tmdbIds: [5] }, ensure);
      await addItems(db, "a", { slug, tmdbIds: [5, 6], mediaType: "tv" }, ensure);
      await setNote(db, "a", { slug, tmdbId: 5, mediaType: "tv", note: "so good" });
      let e = await getListEntries(db, slug, "a", T, "US");
      expect(e.map((x) => [x.key, x.note])).toEqual([[5, null], [-5, "so good"], [-6, null]]);
      await moveItem(db, "a", { slug, tmdbId: 6, mediaType: "tv", to: 0 });
      e = await getListEntries(db, slug, "a", T, "US");
      expect(e.map((x) => x.key)).toEqual([-6, 5, -5]);
      await removeItem(db, "a", { slug, tmdbId: 5, mediaType: "tv" });
      expect((await getListEntries(db, slug, "a", T, "US")).map((x) => x.key)).toEqual([-6, 5]); // the movie 5 stays
      await expect(setNote(db, "a", { slug, tmdbId: 5, mediaType: "tv", note: "x" })).rejects.toThrow(/isn’t on the list/);
    });

    it("the picker and 'lists with this' look at one media type; Watched counts per type", async () => {
      const slug = await mk({ visibility: "public" });
      await addItems(db, "a", { slug, tmdbIds: [5], mediaType: "tv" }, ensure);
      expect((await pickerLists(db, "a", 5, "tv")).map((p) => p.has)).toEqual([true]);
      expect((await pickerLists(db, "a", 5)).map((p) => p.has)).toEqual([false]);
      expect((await listsWithMovie(db, null, 5, 8, "tv")).map((l) => l.name)).toEqual(["Mixed"]);
      expect(await listsWithMovie(db, null, 5)).toEqual([]);
      await setStatus(db, "a", { tmdbId: 5, mediaType: "tv", status: "watched" }, fetchTitle);
      expect([...(await watchedAmong(db, "a", [{ tmdbId: 5, mediaType: "tv" }, { tmdbId: 5 }]))]).toEqual([-5]);
    });

    it("a show can be the list's cover (backdrop of the show); a movie with the same id is a different cover; removing the cover show resets it", async () => {
      await db.update(shows).set({ backdropPath: "/show-backdrop.jpg" }).where(eq(shows.tmdbId, 5));
      await db.update(movies).set({ backdropPath: "/movie-backdrop.jpg" }).where(eq(movies.tmdbId, 5));
      const slug = await mk();
      await addItems(db, "a", { slug, tmdbIds: [5], mediaType: "tv" }, ensure);
      // The movie with id 5 isn't on the list: it can't be the cover.
      await expect(updateList(db, "a", { slug, coverMovieId: 5 })).rejects.toThrow(/cover has to be a title on the list/);
      await updateList(db, "a", { slug, coverMovieId: 5, coverMediaType: "tv" });
      const view = (await getListView(db, "a", slug))!;
      expect(view.list).toMatchObject({ coverMovieId: 5, coverMediaType: "tv" });
      expect((await myLists(db, "a"))[0].coverBackdrop).toBe("/show-backdrop.jpg");
      await addItems(db, "a", { slug, tmdbIds: [5] }, ensure);
      await removeItem(db, "a", { slug, tmdbId: 5 }); // the MOVIE with the same id: the cover (the show) stays
      expect((await getListView(db, "a", slug))!.list.coverMovieId).toBe(5);
      await removeItem(db, "a", { slug, tmdbId: 5, mediaType: "tv" });
      expect((await getListView(db, "a", slug))!.list).toMatchObject({ coverMovieId: null, coverMediaType: "movie" });
      await expect(updateList(db, "a", { slug, coverMovieId: 5, coverMediaType: "series" })).rejects.toBeInstanceOf(ZodError);
    });

    it("the count word: movies, shows, or titles when mixed", () => {
      expect(listUnit([])).toBe("movies");
      expect(listUnit([{ mediaType: "movie" }])).toBe("movies");
      expect(listUnit([{ mediaType: "tv" }, { mediaType: "tv" }])).toBe("shows");
      expect(listUnit([{ mediaType: "tv" }, { mediaType: "movie" }])).toBe("titles");
      expect(unitLabel(1, "movies")).toBe("movie");
      expect(unitLabel(1, "shows")).toBe("show");
      expect(unitLabel(1, "titles")).toBe("title");
      expect(unitLabel(4, "titles")).toBe("titles");
    });
  });
});
