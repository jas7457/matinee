import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({
  db: null as unknown,
  defaults: { prefs: {} as Record<string, string>, user: null as null | { id: string } },
  extras: null as unknown,
  tmdb: null as unknown,
}));
vi.mock("@/db", async () => ({ get db() { return h.db; }, schema: await import("../db/schema") }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("./user-prefs", () => ({ getDefaults: async () => h.defaults }));
vi.mock("./tmdb-extras", () => ({ getMovieExtras: async () => h.extras }));
vi.mock("./tmdb", async () => ({
  TmdbError: class TmdbError extends Error {
    constructor(m: string, readonly status: number) {
      super(m);
    }
  },
  getMovie: async () => {
    if (h.tmdb instanceof Error) throw h.tmdb;
    return h.tmdb;
  },
}));

const { movies, ratings, providers, services, availability, user, userSettings, userTitles, writeLimits, friendships, userBlocks, notifications } = schema;
const FUTURE = "2999-12-05";

describe("movie preview data (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  let mod: typeof import("./movie-preview");
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-preview-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
    mod = await import("./movie-preview");
  });

  beforeEach(async () => {
    for (const t of [notifications, friendships, userBlocks, userTitles, writeLimits, userSettings, user, availability, ratings, movies, providers, services]) await db.delete(t);
    h.extras = { tagline: "Rules", certification: "R", directors: [{ id: 1, name: "David Fincher" }], writers: [], cast: [1, 2, 3, 4, 5].map((n) => ({ id: n, name: `Actor ${n}`, character: null, profilePath: null })), trailerKey: "SUXWAEX2jlg", releaseDate: "1999-10-15" };
    h.defaults = { prefs: {}, user: null };
  });

  const addMovie = async (over: Record<string, unknown> = {}) => {
    await db.insert(movies).values({ tmdbId: 550, title: "Fight Club", sortTitle: "fight club", overview: "An insomniac.", runtime: 139, usTheatricalDate: "1999-10-15", ...over });
    await db.insert(ratings).values({ movieId: 550, rtCritic: 79, rtCriticCount: 200, rtAudience: 96, rtAudienceCount: 250000, imdbRating: 8.8, imdbVotes: 2_300_000, metacritic: 67, metacriticCount: 35, letterboxd: 4.2, letterboxdVotes: 3_000_000 });
    await db.insert(services).values({ key: "netflix", name: "Netflix", sortOrder: 1 });
    await db.insert(providers).values({ id: 8, name: "Netflix", serviceKey: "netflix" });
    await db.insert(availability).values({ movieId: 550, providerId: 8, type: "flatrate" });
  };

  it("a movie in our database: everything the panel needs, trimmed", async () => {
    await addMovie();
    const p = (await mod.getPreviewPublic(550))!;
    expect(p).toMatchObject({ id: 550, known: true, title: "Fight Club", year: 1999, runtime: 139, certification: "R", directors: ["David Fincher"], cast: ["Actor 1", "Actor 2", "Actor 3"], trailerKey: "SUXWAEX2jlg", status: "streaming", arrival: null });
    expect(p.scores).toEqual({
      tomatometer: { value: 79, count: 200 },
      popcornmeter: { value: 96, count: 250000 },
      imdb: { value: 8.8, count: 2_300_000 },
      metacritic: { value: 67, count: 35 },
      letterboxd: { value: 4.2, count: 3_000_000 },
    });
    expect(p.where).toHaveLength(1);
    expect(p.where[0]).toMatchObject({ type: "stream", services: [{ key: "netflix", name: "Netflix", direct: false }] });
    expect(Object.keys(p).sort()).toEqual(["arrival", "backdropPath", "cast", "certification", "directors", "genres", "id", "known", "overview", "posterColor", "posterPath", "runtime", "scores", "status", "tagline", "title", "trailerKey", "where", "year"]);
  });

  it("an upcoming movie gets its arrival line instead of an empty where-to-watch", async () => {
    await db.insert(movies).values({ tmdbId: 7, title: "Soon", sortTitle: "soon", usTheatricalDate: FUTURE });
    const p = (await mod.getPreviewPublic(7))!;
    expect(p.status).toBe("coming");
    expect(p.arrival).toMatch(/^In theaters /);
    expect(p.where).toEqual([]);
    expect(p.scores).toBeNull();
  });

  it("a movie we don't hold: only what TMDB gives, none of our sections", async () => {
    h.tmdb = { id: 9, title: "Elsewhere", overview: "From TMDB.", poster_path: "/p.jpg", backdrop_path: "/b.jpg", runtime: 100, release_date: "2001-02-03", genres: [{ id: 1, name: "Drama" }], adult: false };
    const p = (await mod.getPreviewPublic(9))!;
    expect(p).toMatchObject({ id: 9, known: false, title: "Elsewhere", year: 2001, overview: "From TMDB.", genres: ["Drama"], scores: null, where: [], arrival: null });
    h.tmdb = { id: 9, title: "Upcoming", release_date: FUTURE, adult: false };
    expect((await mod.getPreviewPublic(9))!.arrival).toMatch(/^Coming /);
  });

  it("unknown to TMDB, or adult: nothing", async () => {
    const { TmdbError } = await import("./tmdb");
    h.tmdb = new TmdbError("nope", 404);
    expect(await mod.getPreviewPublic(404)).toBeNull();
    h.tmdb = { id: 5, title: "X", adult: true };
    expect(await mod.getPreviewPublic(5)).toBeNull();
    await addMovie({ adult: true });
    expect(await mod.getPreviewPublic(550)).toBeNull();
  });

  it("the cached public payload never carries anything about the viewer", async () => {
    await addMovie();
    for (const id of ["v", "f"]) {
      await db.insert(user).values({ id, name: id === "v" ? "Vic Viewer" : "Fay Friend", email: `${id}@secret.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user`, services: ["hulu"] });
    }
    await db.insert(friendships).values({ requesterId: "v", addresseeId: "f", status: "accepted" });
    await db.insert(userTitles).values({ userId: "f", tmdbId: 550, status: "watched", rating: 18 });
    await db.insert(userTitles).values({ userId: "v", tmdbId: 550, status: "want_to_watch" });
    h.defaults = { prefs: { services: "hulu" }, user: { id: "v" } };
    const json = JSON.stringify(await mod.getPreviewPublic(550));
    for (const secret of ["Fay", "Vic", "secret.example", "v_user", "f_user", "hulu", "want_to_watch", "services\":[\"hulu"]) expect(json, secret).not.toContain(secret);
    expect(mod.getPreviewPublic.length).toBe(1); // takes only the movie id: there is no way to pass a user in
  });

  it("the viewer part: signed out has services from the cookie and no friends", async () => {
    await addMovie();
    h.defaults = { prefs: { services: "netflix,hulu", critics: "5" }, user: null };
    const me = await mod.getPreviewMe(550);
    expect(me).toMatchObject({ signedIn: false, services: ["netflix", "hulu"], friends: null });
    expect(me.thresholds.minCritics).toBe(5);
  });

  it("the viewer part: friends who rated it, each friend's own visibility respected", async () => {
    await addMovie();
    for (const [id, name, shelves] of [["v", "Vic", "friends"], ["a", "Ann Open", "friends"], ["b", "Bo Hidden", "private"], ["c", "Cy Open", "friends"], ["s", "Stranger", "public"]] as const) {
      await db.insert(user).values({ id, name, email: `${id}@x.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user`, shelvesVisibility: shelves });
    }
    for (const f of ["a", "b", "c"]) await db.insert(friendships).values({ requesterId: "v", addresseeId: f, status: "accepted" });
    await db.insert(userTitles).values([
      { userId: "a", tmdbId: 550, status: "watched", rating: 16 },
      { userId: "b", tmdbId: 550, status: "watched", rating: 4 }, // private shelves: invisible to me
      { userId: "c", tmdbId: 550, status: "watched", rating: 20 },
      { userId: "s", tmdbId: 550, status: "watched", rating: 8 }, // not my friend
    ]);
    h.defaults = { prefs: {}, user: { id: "v" } };
    const me = await mod.getPreviewMe(550);
    expect(me.signedIn).toBe(true);
    expect(me.friends).toMatchObject({ ratedCount: 2, average: 4.5 });
    expect(me.friends!.names.sort()).toEqual(["Ann", "Cy"]);
    expect(JSON.stringify(me)).not.toMatch(/Bo|Stranger|x\.example|_user/);
  });
});
