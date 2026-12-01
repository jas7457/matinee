import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import tmdbMovie from "../lib/__fixtures__/tmdb-movie.json";
import { addDays, todayUS } from "../lib/format";
import { finishCountryBootstrap } from "./country-bootstrap";
import { pruneCountries } from "./retention";
import { readyKey, syncMovie, trackingKey, type SyncDb } from "./run";

const h = vi.hoisted(() => ({ countries: ["US", "CA"] as string[] }));
vi.mock("../lib/countries", async (orig) => ({ ...(await orig<typeof import("../lib/countries")>()), syncCountries: () => h.countries }));

const { movies, titleCountry, availability, syncState, providers } = schema;
const TODAY = todayUS();
const day = (n: number) => addDays(TODAY, n);

let db: SyncDb;
beforeAll(async () => {
  const d = drizzle(mkdtempSync(join(tmpdir(), "pg-country-sync-")), { schema });
  await migrate(d, { migrationsFolder: "./drizzle" });
  db = d as unknown as SyncDb;
});
beforeEach(async () => {
  h.countries = ["US", "CA"];
  await db.delete(availability);
  await db.delete(movies);
  await db.delete(syncState);
  await db.delete(providers);
});
afterEach(() => vi.unstubAllGlobals());

const prov = (id: number, name: string) => ({ provider_id: id, provider_name: name, logo_path: "/l.jpg", display_priority: 1 });
type Entry = { type: number; date: string; note?: string; cert?: string };
const releases = (country: string, entries: Entry[]) => ({ iso_3166_1: country, release_dates: entries.map((e) => ({ type: e.type, release_date: `${e.date}T00:00:00.000Z`, note: e.note ?? "", certification: e.cert ?? "" })) });

/** TMDB's details for one movie, with US and Canadian entries (the real shape: every country in one payload). */
function mockTmdb(o: { us?: Entry[]; ca?: Entry[]; usOffers?: Record<string, unknown[]>; caOffers?: Record<string, unknown[]>; extra?: Record<string, unknown> }) {
  process.env.TMDB_READ_TOKEN = "t";
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(String(input));
    if (!url.pathname.startsWith("/3/movie/")) return new Response("nope", { status: 404 });
    const rd = [...(o.us ? [releases("US", o.us)] : []), ...(o.ca ? [releases("CA", o.ca)] : [])];
    const wp: Record<string, unknown> = {};
    if (o.usOffers) wp.US = o.usOffers;
    if (o.caOffers) wp.CA = o.caOffers;
    return new Response(
      JSON.stringify({ ...tmdbMovie, id: Number(url.pathname.split("/").pop()), poster_path: "/p.jpg", popularity: 25, vote_count: 500, runtime: 110, genres: [], release_dates: { results: rd }, "watch/providers": { results: wp }, ...o.extra }),
      { status: 200 },
    );
  });
}
const ca = async (id: number) => (await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, id), eq(titleCountry.country, "CA"))))[0];
const us = async (id: number) => (await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, id), eq(titleCountry.country, "US"))))[0];
const offers = async (id: number) => (await db.select().from(availability).where(eq(availability.movieId, id))).map((r) => `${r.country}:${r.providerId}:${r.type}`).sort();
const ready = () => db.insert(syncState).values([{ key: trackingKey("CA"), value: day(-100) }, { key: readyKey("CA"), value: { at: day(-1) } }]);

describe("syncMovie writes every synced country from one details call", () => {
  it("Canadian offers go in their own rows; the US row and the legacy columns stay the US's", async () => {
    mockTmdb({
      us: [{ type: 3, date: "2026-02-06", cert: "R" }, { type: 4, date: "2026-03-20" }],
      ca: [{ type: 3, date: "2026-02-06", cert: "14A" }],
      usOffers: { flatrate: [prov(8, "Netflix")] },
      caOffers: { flatrate: [prov(230, "Crave")], rent: [prov(2, "Apple TV")] },
    });
    await syncMovie(db, 1);
    expect(await offers(1)).toEqual(["CA:230:flatrate", "CA:2:rent", "US:8:flatrate"]);
    const [m] = await db.select().from(movies).where(eq(movies.tmdbId, 1));
    expect(m).toMatchObject({ isAvailable: true, usTheatricalDate: "2026-02-06", usDigitalDate: "2026-03-20" });
    expect(await us(1)).toMatchObject({ isAvailable: true, isListed: true, certification: "R", theatricalDate: "2026-02-06", digitalDate: "2026-03-20", homeDateFallback: false });
    expect(await ca(1)).toMatchObject({ isAvailable: true, isListed: true, certification: "14A", theatricalDate: "2026-02-06" });
    // The Providers table knows Crave now (it is a service of its own).
    expect((await db.select().from(providers).where(eq(providers.id, 230)))[0].serviceKey).toBe("crave");
  });

  it("Canada has no digital date: the US one stands in, and the row says so; its own theatrical date is never borrowed", async () => {
    mockTmdb({ us: [{ type: 3, date: "2026-02-06" }, { type: 4, date: "2026-03-20" }], ca: [], usOffers: { flatrate: [prov(8, "Netflix")] }, caOffers: { flatrate: [prov(230, "Crave")] } });
    await syncMovie(db, 2);
    expect(await ca(2)).toMatchObject({ theatricalDate: null, digitalDate: "2026-03-20", firstReleaseDate: "2026-02-06", homeReleaseDate: "2026-03-20", homeDateFallback: true });
  });

  it("a home date that only MDBList knows (a US-sourced digital date) is marked as borrowed in Canada, not in the US", async () => {
    await db.insert(movies).values({ tmdbId: 30, title: "M30", sortTitle: "m30", mdblistDigitalDate: day(-20) });
    mockTmdb({ us: [{ type: 3, date: day(-60) }], ca: [{ type: 3, date: day(-60) }], usOffers: { flatrate: [prov(8, "Netflix")] }, caOffers: { flatrate: [prov(230, "Crave")] } });
    await syncMovie(db, 30);
    expect(await ca(30)).toMatchObject({ homeReleaseDate: day(-20), homeDateFallback: true });
    expect(await us(30)).toMatchObject({ homeReleaseDate: day(-20), homeDateFallback: false });
  });

  it("Canada's own digital date wins and is not a fallback", async () => {
    mockTmdb({ us: [{ type: 3, date: "2026-02-06" }, { type: 4, date: "2026-03-20" }], ca: [{ type: 3, date: "2026-02-07" }, { type: 4, date: "2026-03-25" }], usOffers: { flatrate: [prov(8, "Netflix")] }, caOffers: { flatrate: [prov(230, "Crave")] } });
    await syncMovie(db, 3);
    expect(await ca(3)).toMatchObject({ theatricalDate: "2026-02-07", digitalDate: "2026-03-25", homeReleaseDate: "2026-03-25", homeDateFallback: false });
  });

  it("a Canada-only title (no US dates, nothing on a US service) is listed in Canada and not in the US", async () => {
    mockTmdb({ us: [], ca: [{ type: 3, date: "2026-04-01" }], caOffers: { flatrate: [prov(314, "CBC Gem")] } });
    await syncMovie(db, 4);
    expect(await ca(4)).toMatchObject({ isAvailable: true, isListed: true, firstReleaseDate: "2026-04-01" });
    expect(await us(4)).toMatchObject({ isAvailable: false, isListed: false });
  });

  it("a title nobody in Canada can watch or dates there gets no Canadian row", async () => {
    mockTmdb({ us: [{ type: 3, date: "2026-02-06" }], usOffers: { flatrate: [prov(8, "Netflix")] } });
    await syncMovie(db, 5);
    expect(await ca(5)).toBeUndefined();
    expect(await offers(5)).toEqual(["US:8:flatrate"]);
  });

  it("bootstrap → finish → the same title read again: its home date does not move and nothing in Canada is new", async () => {
    // A recent movie with no digital date: the home date is its theatrical date, never the day it was re-read.
    mockTmdb({ us: [{ type: 3, date: day(-5) }], ca: [{ type: 3, date: day(-5) }], usOffers: { flatrate: [prov(8, "Netflix")] }, caOffers: { flatrate: [prov(230, "Crave")] } });
    await syncMovie(db, 21);
    const before = await ca(21);
    expect(before.firstSeenAvailable).toBeNull();
    const fin = await finishCountryBootstrap(db, "CA", new Date());
    expect(fin.stamped?.movies).toBeGreaterThanOrEqual(1);
    expect((await ca(21)).firstSeenAvailable! <= TODAY).toBe(true);
    await syncMovie(db, 21);
    const after = await ca(21);
    expect(after.homeReleaseDate).toBe(before.homeReleaseDate);
    // "New since yesterday" counts greatest(home date, first seen): nothing arrives today.
    const arrival = [after.homeReleaseDate, after.firstSeenAvailable].filter(Boolean).sort().pop()!;
    expect(arrival < TODAY).toBe(true);
    // A title that arrives after Canada is ready is news.
    await syncMovie(db, 22);
    expect((await ca(22)).firstSeenAvailable).toBe(new Date().toISOString().slice(0, 10));
  });

  it("while Canada is being collected nothing is first seen; afterwards a new arrival is", async () => {
    mockTmdb({ us: [{ type: 3, date: "2026-02-06" }], ca: [{ type: 3, date: "2026-02-06" }], usOffers: { flatrate: [prov(8, "Netflix")] }, caOffers: { flatrate: [prov(230, "Crave")] } });
    await syncMovie(db, 6);
    expect((await ca(6)).firstSeenAvailable).toBeNull();
    await ready();
    await syncMovie(db, 7);
    expect((await ca(7)).firstSeenAvailable).toBe(new Date().toISOString().slice(0, 10));
    expect((await us(7)).firstSeenAvailable).toBe(new Date().toISOString().slice(0, 10));
  });

  it("Coming soon: the US announced digital date stands in for Canada (marked); the theatrical date is only Canada's own", async () => {
    mockTmdb({
      us: [{ type: 3, date: day(10), cert: "PG" }, { type: 4, date: day(40), note: "Netflix" }],
      ca: [{ type: 3, date: day(12), cert: "G" }],
      extra: { vote_count: 0 },
    });
    await syncMovie(db, 8);
    expect(await ca(8)).toMatchObject({ upcomingTheatricalDate: day(12), upcomingHomeDate: day(40), upcomingHomeService: "netflix", upcomingHomeFallback: true });
    expect(await us(8)).toMatchObject({ upcomingTheatricalDate: day(10), upcomingHomeDate: day(40), upcomingHomeFallback: false });
  });

  it("Coming soon: no Canadian theatrical date means none (never guessed), even though the US has one", async () => {
    mockTmdb({ us: [{ type: 3, date: day(10) }], ca: [], extra: { vote_count: 0 } });
    await syncMovie(db, 9);
    expect(await us(9)).toMatchObject({ upcomingTheatricalDate: day(10) });
    expect(await ca(9)).toBeUndefined();
  });

  it("Coming soon: Canada's own announced digital date beats the US one, and a Canadian digital entry that has passed is not replaced", async () => {
    mockTmdb({ us: [{ type: 3, date: day(-60) }, { type: 4, date: day(30) }], ca: [{ type: 4, date: day(35), note: "Crave" }], extra: { vote_count: 0 } });
    await syncMovie(db, 10);
    expect(await ca(10)).toMatchObject({ upcomingHomeDate: day(35), upcomingHomeService: "crave", upcomingHomeFallback: false });
    mockTmdb({ us: [{ type: 3, date: day(-60) }, { type: 4, date: day(30) }], ca: [{ type: 4, date: day(-5) }], caOffers: { rent: [prov(2, "Apple TV")] } });
    await syncMovie(db, 11);
    expect((await ca(11)).upcomingHomeDate).toBeNull();
  });

  it("an old movie's re-release or new streaming deal stays out of Coming soon in Canada too", async () => {
    mockTmdb({ us: [{ type: 3, date: "2010-06-01" }], ca: [{ type: 3, date: day(20) }], extra: { vote_count: 0 } });
    await syncMovie(db, 12);
    expect((await ca(12))?.upcomingTheatricalDate ?? null).toBeNull();
  });

  it("the theaters flag a theaters step set survives the next details sync", async () => {
    mockTmdb({ us: [{ type: 3, date: day(-10) }], ca: [{ type: 3, date: day(-10) }], usOffers: {}, caOffers: { rent: [prov(2, "Apple TV")] } });
    await syncMovie(db, 13);
    await db.update(titleCountry).set({ inTheaters: true, inTheatersSince: day(-9) }).where(and(eq(titleCountry.tmdbId, 13), eq(titleCountry.country, "CA")));
    await syncMovie(db, 13);
    expect(await ca(13)).toMatchObject({ inTheaters: true, inTheatersSince: day(-9) });
  });

  it("a run that reads fewer countries never wipes the others' offers; turning a country off is swept by retention", async () => {
    mockTmdb({ us: [{ type: 3, date: "2026-02-06" }], ca: [{ type: 3, date: "2026-02-06" }], usOffers: { flatrate: [prov(8, "Netflix")] }, caOffers: { flatrate: [prov(230, "Crave")] } });
    await syncMovie(db, 14);
    expect(await offers(14)).toHaveLength(2);
    h.countries = ["US"];
    await syncMovie(db, 14);
    expect(await offers(14)).toEqual(["CA:230:flatrate", "US:8:flatrate"]); // not this sync's business
    expect(await pruneCountries(db)).toMatchObject({ offAvailability: 1 });
    expect(await offers(14)).toEqual(["US:8:flatrate"]);
    expect((await ca(14))).toBeUndefined(); // its country row went too
    expect(await us(14)).toMatchObject({ isAvailable: true });
  });

  it("TMDB forgetting the movie clears its Canadian availability and dates, like the US's", async () => {
    mockTmdb({ us: [{ type: 3, date: "2026-02-06" }], ca: [{ type: 3, date: "2026-02-06" }], usOffers: { flatrate: [prov(8, "Netflix")] }, caOffers: { flatrate: [prov(230, "Crave")] } });
    await syncMovie(db, 15);
    vi.stubGlobal("fetch", async () => new Response("gone", { status: 404 }));
    await syncMovie(db, 15);
    expect(await offers(15)).toEqual([]);
    expect(await ca(15)).toMatchObject({ isAvailable: false, isListed: false });
    expect(await us(15)).toMatchObject({ isAvailable: false, isListed: false });
  });
});
