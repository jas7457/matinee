import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { SYNC_CONFIG } from "./config";
import { nextRefreshAt } from "./logic";
import type { SyncDb } from "./run";
import { notifyNowStreaming } from "./watchlist";
import { isInTheaters, reflagTheaters, runTheatersSync, type TheatersInput } from "./theaters";

const { movies, syncState } = schema;
const TODAY = "2026-11-23";
const day = (n: number) => new Date(Date.parse(TODAY + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const m = (o: Partial<TheatersInput> = {}): TheatersInput => ({ adult: false, runtime: 110, usTheatricalDate: day(-5), tmdbVoteCount: 100, tmdbPopularity: 50, ...o });
const NP = { nowPlaying: true, discover: true };
const DISCOVER_ONLY = { nowPlaying: false, discover: true };

describe("isInTheaters", () => {
  it("accepts a normal now-playing movie", () => expect(isInTheaters(m(), NP, TODAY)).toBe(true));
  it("must appear in this run's lists", () => expect(isInTheaters(m(), { nowPlaying: false, discover: false }, TODAY)).toBe(false));

  it("needs a US theatrical date within the window", () => {
    const w = SYNC_CONFIG.theaters.windowDays;
    expect(isInTheaters(m({ usTheatricalDate: null }), NP, TODAY)).toBe(false);
    expect(isInTheaters(m({ usTheatricalDate: day(-w) }), NP, TODAY)).toBe(true);
    expect(isInTheaters(m({ usTheatricalDate: day(-w - 1) }), NP, TODAY)).toBe(false); // an old movie's re-release
    expect(isInTheaters(m({ usTheatricalDate: day(0) }), NP, TODAY)).toBe(true);
    expect(isInTheaters(m({ usTheatricalDate: day(1) }), NP, TODAY)).toBe(false); // not opened yet
  });
  it("movies only discover found must have opened more recently (they may have left already)", () => {
    const d = SYNC_CONFIG.theaters.discoverOnlyDays;
    expect(isInTheaters(m({ usTheatricalDate: day(-d) }), DISCOVER_ONLY, TODAY)).toBe(true);
    expect(isInTheaters(m({ usTheatricalDate: day(-d - 1), usDigitalDate: day(-1) }), DISCOVER_ONLY, TODAY)).toBe(false);
  });
  it("...unless they haven't gone home yet (no US digital / physical date up to today, not on a service): then up to what discover reads", () => {
    const d = SYNC_CONFIG.theaters.discoverOnlyDays;
    const w = SYNC_CONFIG.theaters.discoverWindowDays;
    expect(isInTheaters(m({ usTheatricalDate: day(-w) }), DISCOVER_ONLY, TODAY)).toBe(true);
    expect(isInTheaters(m({ usTheatricalDate: day(-w - 1) }), DISCOVER_ONLY, TODAY)).toBe(false);
    expect(isInTheaters(m({ usTheatricalDate: day(-d - 1), usDigitalDate: day(-3) }), DISCOVER_ONLY, TODAY)).toBe(false); // already digital
    expect(isInTheaters(m({ usTheatricalDate: day(-d - 1), usPhysicalDate: day(0) }), DISCOVER_ONLY, TODAY)).toBe(false);
    expect(isInTheaters(m({ usTheatricalDate: day(-d - 1), isAvailable: true }), DISCOVER_ONLY, TODAY)).toBe(false);
    expect(isInTheaters(m({ usTheatricalDate: day(-d - 1), usDigitalDate: day(5) }), DISCOVER_ONLY, TODAY)).toBe(true); // announced, not out yet
  });
  it("junk filter: not adult, runtime ≥ 60 (or unknown), votes or popularity", () => {
    expect(isInTheaters(m({ adult: true }), NP, TODAY)).toBe(false);
    expect(isInTheaters(m({ runtime: 59 }), NP, TODAY)).toBe(false);
    expect(isInTheaters(m({ runtime: 60 }), NP, TODAY)).toBe(true);
    expect(isInTheaters(m({ runtime: null }), NP, TODAY)).toBe(true);
    expect(isInTheaters(m({ runtime: 0 }), NP, TODAY)).toBe(true);
    const { minTmdbVotes, minPopularity } = SYNC_CONFIG.theaters;
    expect(isInTheaters(m({ tmdbVoteCount: 0, tmdbPopularity: 1 }), NP, TODAY)).toBe(false);
    expect(isInTheaters(m({ tmdbVoteCount: minTmdbVotes, tmdbPopularity: 1 }), NP, TODAY)).toBe(true);
    expect(isInTheaters(m({ tmdbVoteCount: 0, tmdbPopularity: minPopularity }), NP, TODAY)).toBe(true);
    expect(isInTheaters(m({ tmdbVoteCount: null, tmdbPopularity: null }), NP, TODAY)).toBe(false);
  });
});

describe("isInTheaters: IMDb votes as the third notability alternative (same bar as At Home's newest era)", () => {
  const bar = SYNC_CONFIG.eras[0].minImdbVotes;
  const schemin = (o: Partial<TheatersInput> = {}) => m({ tmdbVoteCount: 9, tmdbPopularity: 1.4, imdbVotes: 1616, usTheatricalDate: day(-50), ...o });
  it("California Schemin' (9 TMDB votes, popularity 1.4, 1,616 IMDb votes, opened 50 days ago) is in theaters when now playing", () => {
    expect(isInTheaters(schemin(), NP, TODAY)).toBe(true);
    expect(isInTheaters(schemin({ imdbVotes: null }), NP, TODAY)).toBe(false); // ratings not in yet
    expect(isInTheaters(schemin({ imdbVotes: undefined }), NP, TODAY)).toBe(false);
  });
  it("uses the shared bar, not another number", () => {
    expect(isInTheaters(schemin({ imdbVotes: bar }), NP, TODAY)).toBe(true);
    expect(isInTheaters(schemin({ imdbVotes: bar - 1 }), NP, TODAY)).toBe(false);
  });
  it("changes nothing else: window, adult, runtime ≥ 60 and a movie that fails every bar all stay out", () => {
    expect(isInTheaters(schemin({ usTheatricalDate: day(-200) }), NP, TODAY)).toBe(false);
    expect(isInTheaters(schemin({ adult: true }), NP, TODAY)).toBe(false);
    expect(isInTheaters(schemin({ runtime: 59 }), NP, TODAY)).toBe(false);
    expect(isInTheaters(schemin({ runtime: 40 }), NP, TODAY)).toBe(false);
    expect(isInTheaters(schemin(), { nowPlaying: false, discover: false }, TODAY)).toBe(false);
    expect(isInTheaters(m({ tmdbVoteCount: 2, tmdbPopularity: 0.6, imdbVotes: 40 }), NP, TODAY)).toBe(false);
  });
});

describe("ratings refresh while in theaters", () => {
  it("is every 2 days even for an old home release, and never slower than the normal tier", () => {
    const now = new Date("2026-11-23T00:00:00Z");
    const days = (d: Date) => (d.getTime() - now.getTime()) / 86_400_000;
    expect(days(nextRefreshAt("2026-01-01", now))).toBe(30);
    expect(days(nextRefreshAt("2026-01-01", now, SYNC_CONFIG, true))).toBe(2);
    expect(days(nextRefreshAt("2026-11-20", now, SYNC_CONFIG, true))).toBe(2);
    expect(days(nextRefreshAt(null, now, SYNC_CONFIG, true))).toBe(2);
  });
});

describe("runTheatersSync (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-th-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  beforeEach(async () => {
    await db.delete(movies);
    await db.delete(syncState);
  });

  /** A fake syncMovie: stores the row the way the real one would (dates, votes, popularity). */
  const rows: Record<number, Partial<typeof movies.$inferInsert>> = {};
  const fakeSync = async (_db: SyncDb, id: number) => {
    const r = rows[id];
    if (!r) throw new Error("boom");
    const v = { title: `Movie ${id}`, sortTitle: `movie ${id}`, ...r };
    await db.insert(movies).values({ tmdbId: id, ...v }).onConflictDoUpdate({ target: movies.tmdbId, set: v });
  };
  const good = { usTheatricalDate: day(-3), tmdbVoteCount: 100, tmdbPopularity: 50, runtime: 100 };
  const flagged = async () => (await db.select({ id: movies.tmdbId }).from(movies).where(eq(movies.inTheaters, true))).map((r) => r.id).sort((a, b) => a - b);
  const NOW = new Date(`${TODAY}T15:00:00Z`);
  const far = () => Date.now() + 60_000;

  it("flags qualifying movies from both lists, skips junk, sets 'since'", async () => {
    Object.assign(rows, {
      1: good, // now playing
      2: good, // discover only
      3: { ...good, adult: true },
      4: { ...good, runtime: 30 },
      5: { ...good, usTheatricalDate: day(-200) }, // a re-release of an old movie
    });
    const s = await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect: async () => ({ nowPlaying: [1, 3, 4, 5], discover: [2, 1] }) });
    expect(s).toMatchObject({ collected: 5, done: true, remaining: 0, failed: 0, flagged: 2 });
    expect(await flagged()).toEqual([1, 2]);
    const [r] = await db.select().from(movies).where(eq(movies.tmdbId, 1));
    expect(r.inTheatersSince).toBe(TODAY);
    expect(r.inTheatersCheckedAt).not.toBeNull();
  });

  it("California Schemin': not flagged until its IMDb votes arrive, then flagged right away (same run), and it stays flagged on the next run", async () => {
    const schemin = { usTheatricalDate: day(-50), tmdbVoteCount: 9, tmdbPopularity: 1.4, runtime: 107 };
    Object.assign(rows, { 1: schemin, 2: schemin });
    const collect = async () => ({ nowPlaying: [1, 2], discover: [] });
    const first = await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect });
    expect(first.flagged).toBe(0);
    expect(await flagged()).toEqual([]);
    // The ratings step brings MDBList's votes: movie 1 has 1,616, movie 2 only 40.
    await db.insert(schema.ratings).values([{ movieId: 1, imdbVotes: 1616, fetchedAt: NOW }, { movieId: 2, imdbVotes: 40, fetchedAt: NOW }]);
    expect(await reflagTheaters(db, [1, 2], NOW)).toBe(1);
    expect(await flagged()).toEqual([1]);
    const [r] = await db.select().from(movies).where(eq(movies.tmdbId, 1));
    expect(r.inTheatersSince).toBe(TODAY);
    // Next day's run evaluates with the stored ratings straight away.
    await runTheatersSync(db, fakeSync, { deadline: far(), now: new Date(NOW.getTime() + 20 * 3_600_000), collect });
    expect(await flagged()).toEqual([1]);
  });

  it("reflagTheaters only touches movies from the current candidate lists", async () => {
    Object.assign(rows, { 1: { usTheatricalDate: day(-10), tmdbVoteCount: 9, tmdbPopularity: 1.4, runtime: 107 } });
    await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect: async () => ({ nowPlaying: [1], discover: [] }) });
    await db.insert(movies).values({ tmdbId: 50, title: "Other", sortTitle: "other", usTheatricalDate: day(-10), tmdbVoteCount: 9, tmdbPopularity: 1.4, runtime: 107 });
    await db.insert(schema.ratings).values([{ movieId: 1, imdbVotes: 5000, fetchedAt: NOW }, { movieId: 50, imdbVotes: 5000, fetchedAt: NOW }]);
    expect(await reflagTheaters(db, [1, 50], NOW)).toBe(1);
    expect(await flagged()).toEqual([1]);
    expect(await reflagTheaters(db, [], NOW)).toBe(0);
  });

  it("clears movies that drop out of the lists, keeps 'since' for ones that stay", async () => {
    Object.assign(rows, { 1: good, 2: good });
    const first = await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect: async () => ({ nowPlaying: [1, 2], discover: [] }) });
    expect(first.flagged).toBe(2);
    // Next day: 2 is gone from TMDB's lists; 1 stays.
    const later = new Date(NOW.getTime() + 20 * 3_600_000);
    const second = await runTheatersSync(db, fakeSync, { deadline: far(), now: later, collect: async () => ({ nowPlaying: [1], discover: [] }) });
    expect(second.cleared).toBe(1);
    expect(await flagged()).toEqual([1]);
    const [gone] = await db.select().from(movies).where(eq(movies.tmdbId, 2));
    expect(gone.inTheatersSince).toBeNull();
    const [stay] = await db.select().from(movies).where(eq(movies.tmdbId, 1));
    expect(stay.inTheatersSince).toBe(TODAY);
  });

  it("clears a movie that is still listed but whose window ran out", async () => {
    Object.assign(rows, { 1: { ...good, usTheatricalDate: day(-70) } });
    await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect: async () => ({ nowPlaying: [1], discover: [] }) });
    expect(await flagged()).toEqual([1]);
    const later = new Date(NOW.getTime() + 8 * 86_400_000); // now 78 days after opening
    await runTheatersSync(db, fakeSync, { deadline: far(), now: later, collect: async () => ({ nowPlaying: [1], discover: [] }) });
    expect(await flagged()).toEqual([]);
  });

  it("doesn't collect again within the gap, and a failed movie doesn't stop the rest", async () => {
    Object.assign(rows, { 1: good });
    let collected = 0;
    const collect = async () => ((collected++, { nowPlaying: [1, 99], discover: [] })); // 99 has no data: fake sync throws
    const a = await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect });
    expect(a).toMatchObject({ failed: 1, flagged: 1, done: true });
    await runTheatersSync(db, fakeSync, { deadline: far(), now: new Date(NOW.getTime() + 3_600_000), collect });
    expect(collected).toBe(1);
  });

  it("resumes where it stopped when the deadline hits", async () => {
    for (let i = 1; i <= 20; i++) rows[i] = good;
    const ids = Array.from({ length: 20 }, (_, i) => i + 1);
    const collect = async () => ({ nowPlaying: ids, discover: [] });
    const partial = await runTheatersSync(db, fakeSync, { deadline: 0, now: NOW, collect }); // no time at all
    expect(partial).toMatchObject({ done: false, remaining: 20, synced: 0 });
    const rest = await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect });
    expect(rest).toMatchObject({ done: true, remaining: 0, flagged: 20 });
  });

  it("skips fetching details the main sync just refreshed, but still sets the flag", async () => {
    await db.insert(movies).values({ tmdbId: 1, title: "A", sortTitle: "a", ...good, detailsFetchedAt: new Date(NOW.getTime() - 3_600_000) });
    let calls = 0;
    const s = await runTheatersSync(db, async (d, id) => (calls++, fakeSync(d, id)), { deadline: far(), now: NOW, collect: async () => ({ nowPlaying: [1], discover: [] }) });
    expect(calls).toBe(0);
    expect(s.flagged).toBe(1);
  });

  it("a theater movie on someone's Want to watch shelf gets the 'now streaming' notification once it goes to digital", async () => {
    await db.insert(schema.user).values({ id: "u1", name: "u1", email: "u1@example.com" }).onConflictDoNothing();
    await db.insert(schema.services).values({ key: "netflix", name: "Netflix", sortOrder: 1 }).onConflictDoNothing();
    await db.insert(schema.providers).values({ id: 8, name: "Netflix", serviceKey: "netflix" }).onConflictDoNothing();
    // In theaters, not streaming; u1 saved it.
    rows[7] = { ...good, isAvailable: false };
    const collect = async () => ({ nowPlaying: [7], discover: [] });
    await runTheatersSync(db, fakeSync, { deadline: far(), now: NOW, collect });
    await db.insert(schema.userTitles).values({ userId: "u1", mediaType: "movie", tmdbId: 7, status: "want_to_watch", availableAtAdd: false });
    expect(await notifyNowStreaming(db)).toBe(0);
    // A day later the theaters step re-syncs it and TMDB now lists a service.
    rows[7] = { ...good, isAvailable: true };
    await db.insert(schema.availability).values({ movieId: 7, providerId: 8, type: "flatrate" }).onConflictDoNothing();
    await runTheatersSync(db, fakeSync, { deadline: far(), now: new Date(NOW.getTime() + 20 * 3_600_000), collect });
    expect(await flagged()).toEqual([7]); // still in theaters too
    expect(await notifyNowStreaming(db)).toBe(1);
    expect(await notifyNowStreaming(db)).toBe(0);
  });
});
