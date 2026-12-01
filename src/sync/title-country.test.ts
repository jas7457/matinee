import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { availability, movies, providers, shows, titleCountry } from "../db/schema";
import { makeDb } from "../test/tv-helpers";
import { verifyCountryParity } from "./verify-country";

const movie = (id: number, over: Partial<typeof movies.$inferInsert> = {}) => ({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, ...over });
const us = (db: Awaited<ReturnType<typeof makeDb>>, kind: "movie" | "tv", id: number) =>
  db.select().from(titleCountry).where(sql`${titleCountry.mediaType} = ${kind} and ${titleCountry.tmdbId} = ${id} and ${titleCountry.country} = 'US'`).then((r) => r[0]);

describe("title_country (migration 0035)", () => {
  it("the triggers mirror a movie's legacy US columns on insert and update, and delete the rows with the title", async () => {
    const db = await makeDb("tc-trigger");
    await db.insert(movies).values(movie(1, { isAvailable: true, isListed: true, usTheatricalDate: "2026-01-10", usDigitalDate: "2026-02-01", firstUsReleaseDate: "2026-01-10", homeReleaseDate: "2026-02-01", upcomingHomeDate: "2026-12-30", upcomingHomeService: "netflix" }));
    let row = await us(db, "movie", 1);
    expect(row).toMatchObject({ isAvailable: true, isListed: true, theatricalDate: "2026-01-10", digitalDate: "2026-02-01", firstReleaseDate: "2026-01-10", homeReleaseDate: "2026-02-01", upcomingHomeDate: "2026-12-30", upcomingHomeService: "netflix", homeDateFallback: false, upcomingHomeFallback: false, inTheaters: false });
    await db.update(movies).set({ inTheaters: true, inTheatersSince: "2026-03-01", isAvailable: false }).where(eq(movies.tmdbId, 1));
    row = await us(db, "movie", 1);
    expect(row).toMatchObject({ inTheaters: true, inTheatersSince: "2026-03-01", isAvailable: false });
    // A row of another country survives updates of the title, and goes away with it.
    await db.insert(titleCountry).values({ mediaType: "movie", tmdbId: 1, country: "CA", isAvailable: true });
    await db.update(movies).set({ title: "Renamed" }).where(eq(movies.tmdbId, 1));
    expect((await db.select().from(titleCountry).where(eq(titleCountry.tmdbId, 1))).map((r) => r.country).sort()).toEqual(["CA", "US"]);
    await db.delete(movies).where(eq(movies.tmdbId, 1));
    expect(await db.select().from(titleCountry).where(eq(titleCountry.tmdbId, 1))).toEqual([]);
  });

  it("an update that changes none of the mirrored columns leaves the US row alone (migration 0036); a change to one still mirrors", async () => {
    const db = await makeDb("tc-when");
    await db.insert(movies).values(movie(5, { isAvailable: true, isListed: true }));
    await db.insert(shows).values({ tmdbId: 6, name: "S", sortName: "s", isAvailable: true, contentRating: "TV-14" });
    const old = new Date("2020-01-01T00:00:00Z");
    await db.update(titleCountry).set({ updatedAt: old });
    await db.update(movies).set({ title: "Renamed", tmdbPopularity: 12 }).where(eq(movies.tmdbId, 5));
    await db.update(shows).set({ name: "Renamed", tmdbPopularity: 3 }).where(eq(shows.tmdbId, 6));
    expect((await us(db, "movie", 5)).updatedAt).toEqual(old);
    expect((await us(db, "tv", 6)).updatedAt).toEqual(old);
    await db.update(movies).set({ isListed: false }).where(eq(movies.tmdbId, 5));
    await db.update(shows).set({ contentRating: "TV-MA" }).where(eq(shows.tmdbId, 6));
    expect(await us(db, "movie", 5)).toMatchObject({ isListed: false });
    expect((await us(db, "movie", 5)).updatedAt.getTime()).toBeGreaterThan(old.getTime());
    expect(await us(db, "tv", 6)).toMatchObject({ certification: "TV-MA" });
  });

  it("shows mirror availability, listing, first seen and the content rating; a certification written by the sync is kept for movies", async () => {
    const db = await makeDb("tc-show");
    await db.insert(shows).values({ tmdbId: 7, name: "S", sortName: "s", isAvailable: true, isListed: true, firstSeenAvailable: "2026-05-01", contentRating: "TV-MA" });
    expect(await us(db, "tv", 7)).toMatchObject({ isAvailable: true, isListed: true, firstSeenAvailable: "2026-05-01", certification: "TV-MA" });
    await db.insert(movies).values(movie(2));
    await db.update(titleCountry).set({ certification: "R" }).where(sql`${titleCountry.mediaType} = 'movie' and ${titleCountry.tmdbId} = 2`);
    await db.update(movies).set({ isListed: true }).where(eq(movies.tmdbId, 2));
    expect(await us(db, "movie", 2)).toMatchObject({ isListed: true, certification: "R" });
    await db.delete(shows).where(eq(shows.tmdbId, 7));
    expect(await us(db, "tv", 7)).toBeUndefined();
  });

  it("the backfill statements of the migration produce exactly the trigger's rows", async () => {
    const db = await makeDb("tc-backfill");
    await db.insert(movies).values([
      movie(1, { isAvailable: true, isListed: true, usTheatricalDate: "2026-01-10", homeReleaseDate: "2026-02-01", firstUsReleaseDate: "2026-01-10", firstSeenAvailable: "2026-02-02", upcomingTheatricalDate: "2027-01-01" }),
      movie(2, { inTheaters: true, inTheatersSince: "2026-11-01" }),
      movie(3),
    ]);
    await db.insert(shows).values({ tmdbId: 9, name: "S", sortName: "s", isAvailable: true, contentRating: "TV-14" });
    const before = (await db.select().from(titleCountry)).map(({ updatedAt, ...r }) => (void updatedAt, r));
    await db.delete(titleCountry);
    const sqlText = readFileSync("./drizzle/0035_title_country.sql", "utf8");
    for (const stmt of sqlText.split("--> statement-breakpoint").map((x) => x.trim()).filter((x) => /^(--.*\n)?INSERT INTO "title_country"/.test(x))) await db.execute(sql.raw(stmt));
    const after = (await db.select().from(titleCountry)).map(({ updatedAt, ...r }) => (void updatedAt, r));
    const key = (r: { mediaType: string; tmdbId: number }) => `${r.mediaType}${r.tmdbId}`;
    expect(after.sort((a, b) => key(a).localeCompare(key(b)))).toEqual(before.sort((a, b) => key(a).localeCompare(key(b))));
    expect(after).toHaveLength(4);
  });

  it("the parity report is clean after normal writes and names the column that differs", async () => {
    const db = await makeDb("tc-parity");
    await db.insert(movies).values(movie(1, { isListed: true, isAvailable: true, homeReleaseDate: "2026-02-01" }));
    await db.insert(providers).values({ id: 8, name: "Netflix" });
    await db.insert(availability).values({ movieId: 1, providerId: 8, type: "flatrate" });
    expect((await verifyCountryParity(db)).ok).toBe(true);
    await db.update(titleCountry).set({ homeReleaseDate: "2026-02-02" }).where(sql`${titleCountry.tmdbId} = 1`);
    await db.insert(titleCountry).values({ mediaType: "movie", tmdbId: 404, country: "US" });
    const r = await verifyCountryParity(db);
    expect(r.ok).toBe(false);
    expect(r.mismatches).toEqual({ "movie.home_release_date": 1 });
    expect(r.orphans).toBe(1);
  });

  it("the report counts rows per country and names impossible states", async () => {
    const db = await makeDb("tc-anomalies");
    await db.insert(movies).values(movie(1, { isAvailable: true, isListed: true }));
    await db.insert(providers).values({ id: 8, name: "Netflix" });
    await db.insert(availability).values({ movieId: 1, providerId: 8, type: "flatrate" });
    await db.insert(titleCountry).values({ mediaType: "movie", tmdbId: 1, country: "CA", isAvailable: true, isListed: true });
    let r = await verifyCountryParity(db);
    expect(r.countries).toEqual([{ country: "CA", mediaType: "movie", rows: 1, available: 1, listed: 1 }, { country: "US", mediaType: "movie", rows: 1, available: 1, listed: 1 }]);
    expect(r.anomalies).toEqual({ "movie available without an offer": 1 }); // Canada says available, but there is no Canadian offer
    await db.insert(availability).values({ movieId: 1, providerId: 8, type: "flatrate", country: "CA" });
    await db.insert(availability).values({ movieId: 1, providerId: 8, type: "rent", country: "CA" });
    r = await verifyCountryParity(db);
    expect(r.anomalies).toEqual({});
    await db.delete(titleCountry).where(sql`${titleCountry.country} = 'CA'`);
    r = await verifyCountryParity(db);
    expect(r.anomalies).toEqual({ "movie offers without a row for the country": 1 });
    expect(r.ok).toBe(false);
  });

  it("availability is keyed by country: the same offer can exist in two countries, and a bad code is refused", async () => {
    const db = await makeDb("tc-availability");
    await db.insert(movies).values(movie(1));
    await db.insert(providers).values({ id: 8, name: "Netflix" });
    await db.insert(availability).values([
      { movieId: 1, providerId: 8, type: "flatrate" },
      { movieId: 1, providerId: 8, type: "flatrate", country: "CA" },
    ]);
    expect((await db.select().from(availability)).map((r) => r.country).sort()).toEqual(["CA", "US"]);
    await expect(db.insert(availability).values({ movieId: 1, providerId: 8, type: "rent", country: "usa" })).rejects.toThrow();
  });
});
