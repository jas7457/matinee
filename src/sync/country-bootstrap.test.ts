import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { bootstrapKey, finishCountryBootstrap, repairCountry, runCountryBootstrap, stampBootstrappedFirstSeen } from "./country-bootstrap";
import { readyKey, trackingKey, type SyncDb } from "./run";

const { movies, shows, syncState, titleCountry, availability, providers } = schema;
let db: SyncDb;
beforeAll(async () => {
  const d = drizzle(mkdtempSync(join(tmpdir(), "pg-bootstrap-")), { schema });
  await migrate(d, { migrationsFolder: "./drizzle" });
  db = d as unknown as SyncDb;
});
beforeEach(async () => {
  await db.delete(syncState);
  await db.delete(movies);
  await db.delete(shows);
  for (const id of [5, 1, 3, 2, 4]) await db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, adult: id === 4 });
  for (const id of [20, 10]) await db.insert(shows).values({ tmdbId: id, name: `S${id}`, sortName: `s${id}` });
});

describe("country bootstrap", () => {
  it("re-reads every movie then every show, in id order, skipping adult titles, and says when it is done", async () => {
    const seen: string[] = [];
    const s = await runCountryBootstrap(db, "CA", async (_d, id) => void seen.push(`m${id}`), { deadline: Date.now() + 10_000, chunk: 2, syncShowFn: async (_d, id) => void seen.push(`s${id}`) });
    expect(seen).toEqual(["m1", "m2", "m3", "m5", "s10", "s20"]);
    expect(s).toMatchObject({ done: true, movies: 4, shows: 2, failed: 0 });
  });

  it("resumes where it stopped, and a failing title is counted, not fatal", async () => {
    const seen: string[] = [];
    const sync = async (_d: SyncDb, id: number) => {
      if (id === 2) throw new Error("boom");
      seen.push(`m${id}`);
    };
    // The deadline passes after the first chunk.
    let calls = 0;
    const first = await runCountryBootstrap(db, "CA", async (d, id) => { calls++; await sync(d, id); }, { deadline: Date.now() + 5, chunk: 2, syncShowFn: async () => {} });
    expect(calls).toBeGreaterThan(0);
    const cursor = (await db.select().from(syncState).where(eq(syncState.key, bootstrapKey("CA"))))[0].value as { lastId: number };
    expect(cursor.lastId).toBeGreaterThan(0);
    const rest = await runCountryBootstrap(db, "CA", sync, { deadline: Date.now() + 10_000, chunk: 2, syncShowFn: async () => {} });
    expect(rest.done || first.done).toBe(true);
    expect(rest.failed).toBe(1);
    expect(seen.sort()).toEqual(["m1", "m3", "m5"]);
  });

  it("finishing marks the country ready once and records the day tracking started", async () => {
    const a = await finishCountryBootstrap(db, "CA", new Date("2026-12-01T10:00:00Z"));
    expect(a).toMatchObject({ trackingStarted: "2026-12-01", alreadyReady: false });
    expect((await db.select().from(syncState).where(eq(syncState.key, readyKey("CA")))).length).toBe(1);
    expect((await db.select().from(syncState).where(eq(syncState.key, trackingKey("CA"))))[0].value).toBe("2026-12-01");
    expect(await finishCountryBootstrap(db, "CA", new Date("2026-12-09T10:00:00Z"))).toEqual({ trackingStarted: "2026-12-01", alreadyReady: true });
  });

  it("stamping gives available titles with no first-seen day a day on or before the tracking day (movies: their home date; shows: the US row's day, else the latest season), once", async () => {
    await db.delete(titleCountry);
    await db.update(shows).set({ latestSeasonAirDate: "2026-10-05" }).where(eq(shows.tmdbId, 10));
    await db.insert(titleCountry).values([
      { mediaType: "movie", tmdbId: 1, country: "CA", isAvailable: true, homeReleaseDate: "2026-11-20" }, // its own home date
      { mediaType: "movie", tmdbId: 2, country: "CA", isAvailable: true, homeReleaseDate: "2026-12-20" }, // a date after the day: capped
      { mediaType: "movie", tmdbId: 3, country: "CA", isAvailable: true }, // no date: the day
      { mediaType: "movie", tmdbId: 5, country: "CA", isAvailable: false }, // not available: left empty
      { mediaType: "movie", tmdbId: 4, country: "CA", isAvailable: true, firstSeenAvailable: "2026-11-01", homeReleaseDate: "2026-10-01" }, // already stamped: untouched
      { mediaType: "tv", tmdbId: 10, country: "CA", isAvailable: true },
      { mediaType: "tv", tmdbId: 20, country: "CA", isAvailable: true },
    ]);
    await db.update(titleCountry).set({ isAvailable: true, firstSeenAvailable: "2026-10-20" }).where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, 10), eq(titleCountry.country, "US"))); // the mirror trigger made the US row
    expect(await stampBootstrappedFirstSeen(db, "CA", "2026-12-01", { dryRun: true })).toEqual({ movies: 3, shows: 2 });
    expect((await db.select().from(titleCountry).where(eq(titleCountry.country, "CA"))).filter((r) => r.firstSeenAvailable).length).toBe(1); // a dry run writes nothing
    expect(await stampBootstrappedFirstSeen(db, "CA", "2026-12-01")).toEqual({ movies: 3, shows: 2 });
    const fs = async (kind: "movie" | "tv", id: number) => (await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, kind), eq(titleCountry.tmdbId, id), eq(titleCountry.country, "CA"))))[0].firstSeenAvailable;
    expect([await fs("movie", 1), await fs("movie", 2), await fs("movie", 3), await fs("movie", 5), await fs("movie", 4)]).toEqual(["2026-11-20", "2026-12-01", "2026-12-01", null, "2026-11-01"]);
    expect([await fs("tv", 10), await fs("tv", 20)]).toEqual(["2026-10-20", "2026-12-01"]); // US first seen; no season date at all
    expect(await stampBootstrappedFirstSeen(db, "CA", "2026-12-01")).toEqual({ movies: 0, shows: 0 });
  });

  it("repair re-reads only the titles marked available in the country with no offer there", async () => {
    await db.insert(providers).values({ id: 230, name: "Crave" }).onConflictDoNothing();
    for (const [kind, id] of [["movie", 1], ["movie", 2], ["tv", 10]] as const) await db.insert(titleCountry).values({ mediaType: kind, tmdbId: id, country: "CA", isAvailable: true, isListed: true });
    await db.insert(availability).values({ movieId: 2, providerId: 230, type: "flatrate", country: "CA" }); // movie 2 is fine
    const seen: string[] = [];
    const n = await repairCountry(db, "CA", async (_d, id) => void seen.push(`m${id}`), async (_d, id) => void seen.push(`s${id}`), { deadline: Date.now() + 5000 });
    expect(seen.sort()).toEqual(["m1", "s10"]);
    expect(n).toBe(2);
  });
});
