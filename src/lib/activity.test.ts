import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { activityAccess, activityTotals, hydrateActivity, loadActivity } from "./activity";
import { activityCounts, applyActivityView, parseActivityParams, type ActivityTitle } from "./activity-view";
import { getProfile, getProfileCounts } from "./social-queries";

const { movies, shows, userTitles, user, userSettings, friendships, userBlocks, ratings, showRatings, genres, tvGenres, movieGenres, showGenres, services, providers, availability, showAvailability } = schema;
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
  /** Rows of the owner `o` as `viewer` reads them. */
  const read = (viewer: string, opts: Partial<Parameters<typeof loadActivity>[4]> = {}, t = T) => loadActivity(db, viewer, "o", t, { ...opts, country: "US" });

  it("my own titles: every shelf, movies and shows apart (same id), every review flag, stars and dates", async () => {
    const rows = await loadActivity(db, "o", "o", T, { country: "US" });
    expect(rows.map((r) => [r.mediaType, r.tmdbId, r.status])).toEqual([
      ["movie", 7, "want_to_watch"],
      ["movie", 6, "watched"],
      ["movie", 5, "watched"],
      ["tv", 5, "stopped"],
    ]);
    expect(rows.map((r) => r.key)).toEqual([7, 6, 5, -5]);
    expect(rows.find((r) => r.tmdbId === 5 && r.mediaType === "movie")).toMatchObject({ rating: 18, hasReview: true, streamDate: "2015-06-01", firstReleaseDate: "2015-01-01" });
    expect(rows.find((r) => r.mediaType === "tv")).toMatchObject({ rating: 12, title: "Show Five", streamDate: "2025-01-01", firstReleaseDate: "2021-01-01" });
    // light rows carry no card data; hydrating gives it (and the real show item)
    expect(rows.every((r) => !("movie" in r) && !("show" in r))).toBe(true);
    const cards = await hydrateActivity(db, rows, T, "US");
    expect(cards.map((c) => c.key)).toEqual([7, 6, 5, -5]);
    expect(cards.find((c) => c.mediaType === "tv")).toMatchObject({ show: { name: "Show Five" }, movie: { title: "Show Five" } });
  });

  it("someone else's titles: a friend sees friends + public reviews as flags, never the private one, and never any review text", async () => {
    const rows = await read("a");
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
    expect(await read("s")).toEqual([]);
    await db.update(userSettings).set({ shelvesVisibility: "public" }).where(eq(userSettings.userId, "o"));
    const rows = await read("s");
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.hasReview).map((r) => r.tmdbId)).toEqual([7]);
    expect(rows.find((r) => r.tmdbId === 7)!.nowStreaming).toBe(false);
  });

  it("shelves set to private: even a friend gets nothing (ratings and dates follow the shelves setting)", async () => {
    await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "o"));
    expect(await activityAccess(db, "a", "o")).toEqual({ relation: "friend", visible: false });
    expect(await read("a")).toEqual([]);
    // the owner still sees all of it
    expect(await loadActivity(db, "o", "o", T, { country: "US" })).toHaveLength(4);
  });

  it("the relation is derived here, never trusted from the caller: a stranger can't read a friends-only shelf, a friend can", async () => {
    expect(await activityAccess(db, "s", "o")).toEqual({ relation: "none", visible: false });
    expect(await activityAccess(db, "a", "o")).toEqual({ relation: "friend", visible: true });
    expect(await activityAccess(db, "o", "o")).toEqual({ relation: "self", visible: true });
    expect(await read("s")).toEqual([]);
    // a block either way sees nothing, even a friend
    await db.insert(userBlocks).values({ blockerId: "o", blockedId: "a" });
    expect(await activityAccess(db, "a", "o")).toMatchObject({ visible: false });
    expect(await read("a")).toEqual([]);
  });

  it("blocked either way: there is no profile to read (the page is a 404)", async () => {
    await db.insert(userBlocks).values({ blockerId: "o", blockedId: "a" });
    expect(await getProfile(db, "a", "o_user")).toBeNull();
    await db.delete(userBlocks);
    await db.insert(userBlocks).values({ blockerId: "a", blockedId: "o" });
    expect(await getProfile(db, "a", "o_user")).toBeNull();
  });

  it("reads only the owner's rows, caps the list, and counts follow media", async () => {
    const mine = await loadActivity(db, "a", "a", T, { country: "US" });
    expect(mine.map((r) => [r.tmdbId, r.rating])).toEqual([[5, 4]]);
    // titles we hold no row for (movie 999) are left out in SQL, so they neither count nor eat the cap
    expect((await loadActivity(db, "o", "o", T, { country: "US", max: 3 })).map((r) => r.tmdbId)).toEqual([7, 6, 5]);
    const rows = await loadActivity(db, "o", "o", T, { country: "US" });
    expect(activityCounts(rows, "all")).toMatchObject({ all: 4, rated: 3, shelves: { watched: 2, want_to_watch: 1, stopped: 1 } });
    expect(activityCounts(rows, "tv")).toMatchObject({ all: 1, rated: 1 });
    // the header counts (SQL, same rules, not capped) agree with the rows
    expect(await activityTotals(db, "o")).toEqual({ shelves: { want_to_watch: 1, watching: 0, watched: 2, stopped: 1 }, rated: 3 });
    const p = (await getProfile(db, "a", "o_user"))!;
    expect(await getProfileCounts(db, p)).toEqual({ shelves: { want_to_watch: 1, watching: 0, watched: 2, stopped: 1 }, ratings: 3 });
  });

  it("an adult show (never listed, not on a shelf) and a show with no row are skipped like a missing movie", async () => {
    await db.insert(shows).values({ tmdbId: 6, name: "Adult Show", sortName: "adult show", adult: true });
    await db.insert(userTitles).values([
      { userId: "o", mediaType: "tv", tmdbId: 6, status: "watching", statusChangedAt: new Date(2026, 0, 20) },
      { userId: "o", mediaType: "tv", tmdbId: 77, status: "watching", statusChangedAt: new Date(2026, 0, 21) },
    ]);
    expect((await loadActivity(db, "o", "o", T, { country: "US" })).map((r) => r.key)).toEqual([7, 6, 5, -5]);
    expect((await activityTotals(db, "o")).shelves.watching).toBe(0);
  });

  it("nowStreaming only for me: a Want-to-watch title that began streaming after it was added and is on a service now", async () => {
    await db.update(userTitles).set({ availableAtAdd: false, notifiedAt: new Date() }).where(eq(userTitles.userId, "o"));
    // no service row: nothing is streaming, so no chip
    expect((await loadActivity(db, "o", "o", T, { country: "US" })).some((r) => r.nowStreaming)).toBe(false);
    await db.insert(services).values({ key: "netflix", name: "Netflix" });
    await db.insert(providers).values({ id: 8, name: "Netflix", serviceKey: "netflix" });
    await db.insert(availability).values({ movieId: 7, providerId: 8, type: "flatrate" });
    // one qualifying row: mine true…
    const mine = await loadActivity(db, "o", "o", T, { country: "US" });
    expect(mine.filter((r) => r.nowStreaming).map((r) => r.key)).toEqual([7]);
    // …a friend and a stranger (with public shelves) get false for the very same row
    expect((await read("a")).find((r) => r.key === 7)!.nowStreaming).toBe(false);
    await db.update(userSettings).set({ shelvesVisibility: "public" }).where(eq(userSettings.userId, "o"));
    expect((await read("s")).find((r) => r.key === 7)!.nowStreaming).toBe(false);
    // it was already available when added: no chip
    await db.update(userTitles).set({ availableAtAdd: true }).where(eq(userTitles.userId, "o"));
    expect((await loadActivity(db, "o", "o", T, { country: "US" })).some((r) => r.nowStreaming)).toBe(false);
  });
});

/**
 * The performance refactor must change nothing the viewer sees: the light rows (a few columns, scores that count, genre names, service keys)
 * filter and sort exactly like the full card data did. This builds the reference from the hydrated cards (what the old code used) and
 * compares the order for a spread of params.
 */
describe("light rows == card data (equivalence of filtering and sorting)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  const TH = { minCritics: 50, minAudience: 50, minVotes: 1000 };
  const at = (d: number) => new Date(2026, 0, d);
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-activity-eq-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db.insert(user).values({ id: "o", name: "Owner", email: "o@example.com" });
    await db.insert(userSettings).values({ userId: "o", handle: "o_user" });
    await db.insert(genres).values([{ id: 1, name: "Drama" }, { id: 2, name: "Comedy" }]);
    await db.insert(tvGenres).values([{ id: 3, name: "Reality" }, { id: 1, name: "Drama" }]);
    await db.insert(services).values([{ key: "netflix", name: "Netflix" }, { key: "hulu", name: "Hulu" }, { key: "philo", name: "Philo" }]);
    await db.insert(providers).values([{ id: 1, name: "Netflix", serviceKey: "netflix" }, { id: 2, name: "Hulu", serviceKey: "hulu" }, { id: 3, name: "Philo", serviceKey: "philo" }, { id: 4, name: "Other" }]);
    const mv = (id: number, over: Record<string, unknown> = {}) => ({ tmdbId: id, title: `Movie ${String.fromCharCode(64 + id)}`, sortTitle: `movie ${String.fromCharCode(64 + id)}`.toLowerCase(), runtime: 80 + id * 10, firstUsReleaseDate: `${2000 + id * 3}-03-01`, homeReleaseDate: `${2001 + id * 2}-04-01`, ...over });
    await db.insert(movies).values([mv(1), mv(2), mv(3), mv(4, { runtime: null, homeReleaseDate: null, upcomingHomeDate: "2027-01-01" }), mv(5)]);
    await db.insert(movieGenres).values([{ movieId: 1, genreId: 1 }, { movieId: 2, genreId: 2 }, { movieId: 3, genreId: 1 }, { movieId: 3, genreId: 2 }]);
    await db.insert(ratings).values([
      { movieId: 1, rtCritic: 90, rtCriticCount: 200, rtAudience: 80, rtAudienceCount: 900, imdbRating: 8.1, imdbVotes: 50_000 },
      { movieId: 2, rtCritic: 95, rtCriticCount: 10, rtAudience: 60, rtAudienceCount: 100, imdbRating: 7.2, imdbVotes: 500 }, // too few reviews: not counted
      { movieId: 3, rtCritic: 40, rtCriticCount: 80, rtAudience: 99, rtAudienceCount: 60, imdbRating: 9.0, imdbVotes: 2000 },
    ]);
    await db.insert(availability).values([{ movieId: 1, providerId: 1, type: "flatrate" }, { movieId: 2, providerId: 2, type: "rent" }, { movieId: 3, providerId: 4, type: "buy" }]);
    await db.insert(shows).values([
      { tmdbId: 1, name: "Show A", sortName: "show a", episodeRunTime: 45, firstAirDate: "2012-01-01", latestSeasonAirDate: "2024-05-05", isListed: true },
      { tmdbId: 2, name: "Show B", sortName: "show b", episodeRunTime: null, firstAirDate: "2019-01-01", latestSeasonAirDate: null, isListed: true },
    ]);
    await db.insert(showGenres).values([{ showId: 1, genreId: 3 }, { showId: 1, genreId: 1 }, { showId: 2, genreId: 3 }]);
    await db.insert(showRatings).values([{ showId: 1, rtCritic: 70, rtCriticCount: 99, rtAudience: 88, rtAudienceCount: 20, imdbRating: 8.8, imdbVotes: 5000 }]);
    // Show A is on Philo (a live-TV bundle) and Hulu: the card drops Philo, so "Philo" alone must not match it; Show B only on Philo.
    await db.insert(showAvailability).values([{ showId: 1, providerId: 3, type: "flatrate" }, { showId: 1, providerId: 2, type: "flatrate" }, { showId: 2, providerId: 3, type: "flatrate" }]);
    await db.insert(userTitles).values([
      { userId: "o", mediaType: "movie", tmdbId: 1, status: "watched", rating: 18, ratedAt: at(5), watchedAt: at(4), statusChangedAt: at(5), review: "r", reviewVisibility: "public" },
      { userId: "o", mediaType: "movie", tmdbId: 2, status: "watched", rating: 8, ratedAt: at(6), statusChangedAt: at(6) },
      { userId: "o", mediaType: "movie", tmdbId: 3, status: "watching", statusChangedAt: at(7) },
      { userId: "o", mediaType: "movie", tmdbId: 4, status: "want_to_watch", statusChangedAt: at(8), addedAt: at(2) },
      { userId: "o", mediaType: "movie", tmdbId: 5, status: "watched", statusChangedAt: at(9), rating: 12, ratedAt: at(9) },
      { userId: "o", mediaType: "tv", tmdbId: 1, status: "watched", rating: 20, ratedAt: at(10), statusChangedAt: at(10) },
      { userId: "o", mediaType: "tv", tmdbId: 2, status: "stopped", statusChangedAt: at(11) },
    ]);
  });

  const SETS: Record<string, string>[] = [
    {}, { shelf: "all" }, { shelf: "all", sort: "title" }, { shelf: "all", sort: "rt" }, { shelf: "all", sort: "pop" }, { shelf: "all", sort: "imdb" }, { shelf: "all", sort: "release" },
    { shelf: "all", sort: "streaming" }, { shelf: "all", sort: "added" }, { shelf: "all", sort: "rating", rating: "rated" }, { shelf: "all", rating: "4" }, { shelf: "all", rating: "unrated" },
    { shelf: "all", review: "1" }, { shelf: "all", genres: "Drama" }, { shelf: "all", genres: "Comedy,Reality" }, { shelf: "all", len: "100" }, { shelf: "all", released: "2005-2012" },
    { shelf: "all", q: "show" }, { shelf: "all", q: "movie c" }, { shelf: "all", mine: "1" }, { shelf: "all", mine: "1", sort: "title" }, { shelf: "watching" }, { type: "tv", shelf: "all" }, { type: "tv", shelf: "stopped" },
  ];
  for (const services of [["netflix"], ["hulu"], ["philo"], []]) {
    it(`every param set gives the same titles in the same order (my services: ${services.join(",") || "none"})`, async () => {
      for (const q of SETS) {
        const p = parseActivityParams(q, "watched");
        const light = await loadActivity(db, "o", "o", TH, { country: "US", services: p.mine });
        const ctx = { myServices: services, seen: new Set<number>(), thisYear: 2026 };
        const got = applyActivityView(light, p, ctx).map((e) => e.key);
        // Reference: the old model, built from the full cards (title, genre names, runtime, services of `where`, scores that count).
        const cards = await hydrateActivity(db, await loadActivity(db, "o", "o", TH, { country: "US" }), TH, "US");
        const score = (s: { value: number | null; faded: boolean }) => (s.value !== null && !s.faded ? s.value : null);
        const asCards: ActivityTitle[] = cards.map((c) => ({
          ...c,
          title: c.movie.title,
          genres: c.movie.genres,
          runtime: c.movie.runtime,
          tomatometer: score(c.movie.tomatometer),
          popcornmeter: score(c.movie.popcornmeter),
          imdb: score(c.movie.imdb),
          serviceKeys: c.movie.where.flatMap((g) => g.services.map((s) => s.key)),
        }));
        const want = applyActivityView(asCards, p, ctx).map((e) => e.key);
        expect(got, JSON.stringify(q)).toEqual(want);
      }
    });
  }
  it("covers something: the Philo-only show is dropped from Show A's services only when it is also on a real one", async () => {
    const cards = await hydrateActivity(db, await loadActivity(db, "o", "o", TH, { country: "US" }), TH, "US");
    expect(cards.find((c) => c.key === -1)!.movie.where.flatMap((g) => g.services.map((s) => s.key))).toEqual(["hulu"]);
    const light = await loadActivity(db, "o", "o", TH, { country: "US", services: true });
    expect(light.find((r) => r.key === -1)!.serviceKeys).toEqual(["hulu"]);
    expect(light.find((r) => r.key === -2)!.serviceKeys).toEqual(["philo"]);
    // scores only count with enough reviews
    expect(light.find((r) => r.key === 2)).toMatchObject({ tomatometer: null, popcornmeter: 60, imdb: null });
    expect(light.find((r) => r.key === 1)).toMatchObject({ tomatometer: 90, popcornmeter: 80, imdb: 8.1 });
    // services are read only when asked for
    expect((await loadActivity(db, "o", "o", TH, { country: "US" })).every((r) => r.serviceKeys === null)).toBe(true);
  });
});
