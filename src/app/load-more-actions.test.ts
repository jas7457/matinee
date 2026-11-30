import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null } }));
vi.mock("@/lib/country-db", () => ({ getCountry: async () => "US" }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));

import { setNotInterested } from "@/lib/not-interested";
import { loadMoreMovies, loadMoreShows } from "./actions";

const { user, movies, shows, genres, tvGenres, services, providers, availability, showAvailability } = schema;

describe("endless-scroll actions leave out the SESSION user's Not interested titles", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-load-more-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
    await db.insert(genres).values({ id: 1, name: "Horror" });
    await db.insert(tvGenres).values({ id: 18, name: "Drama" }).onConflictDoNothing();
    await db.insert(services).values({ key: "netflix", name: "Netflix" });
    await db.insert(providers).values({ id: 1, name: "Netflix", serviceKey: "netflix" });
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    for (const id of [1, 2]) {
      await db.insert(movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, homeReleaseDate: "2026-03-01", firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, originalLanguage: "en" });
      await db.insert(availability).values({ movieId: id, providerId: 1, type: "flatrate" });
      await db.insert(shows).values({ tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, originalLanguage: "en", tmdbPopularity: 1, isListed: true, isAvailable: true, status: "Returning Series", firstAirDate: "2020-01-01", numberOfSeasons: 1, latestSeasonNumber: 1, latestSeasonAirDate: "2025-01-01" });
      await db.insert(showAvailability).values({ showId: id, providerId: 1, type: "flatrate" });
    }
    await setNotInterested(db, "a", { tmdbId: 1 });
    await setNotInterested(db, "a", { tmdbId: 2, mediaType: "tv" });
  });

  const movieIds = async () => (await loadMoreMovies({}, 0)).items.map((m) => m.tmdbId).sort();
  const showIds = async () => (await loadMoreShows({}, 0)).items.map((m) => m.tmdbId).sort();

  it("movies: the session says who; a smuggled user id in the params changes nothing", async () => {
    as("a");
    expect(await movieIds()).toEqual([2]);
    expect((await loadMoreMovies({ userId: "b" } as never, 0)).items.map((m) => m.tmdbId)).toEqual([2]);
    as("b");
    expect(await movieIds()).toEqual([1, 2]);
    as(null);
    expect(await movieIds()).toEqual([1, 2]);
  });

  it("shows (Now): same", async () => {
    as("a");
    expect(await showIds()).toEqual([1]);
    as("b");
    expect(await showIds()).toEqual([1, 2]);
    as(null);
    expect(await showIds()).toEqual([1, 2]);
  });
});
