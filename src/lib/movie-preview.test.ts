import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { previewMeta } from "./preview";

const h = vi.hoisted(() => ({
  db: null as unknown,
  defaults: { prefs: {} as Record<string, string>, user: null as null | { id: string } },
  extras: null as unknown,
  tmdb: null as unknown,
}));
vi.mock("@/db", async () => ({ get db() { return h.db; }, schema: await import("../db/schema") }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("./user-prefs", () => ({ getDefaults: async () => h.defaults }));
vi.mock("./country-db", () => ({ getCountry: async () => "US" }));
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
    for (const t of [schema.movieGenres, schema.genres, notifications, friendships, userBlocks, userTitles, writeLimits, userSettings, user, availability, ratings, movies, providers, services]) await db.delete(t);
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

  it("a movie in our database: only what the small panel shows", async () => {
    await addMovie({ backdropPath: "/b.jpg", posterPath: "/p.jpg" });
    await db.insert(schema.genres).values([{ id: 18, name: "Drama" }, { id: 53, name: "Thriller" }, { id: 9648, name: "Mystery" }]);
    await db.insert(schema.movieGenres).values([18, 53, 9648].map((genreId) => ({ movieId: 550, genreId })));
    const p = (await mod.getPreviewPublic(550))!;
    expect(p).toMatchObject({ id: 550, title: "Fight Club", overview: "An insomniac.", backdropPath: "/b.jpg", posterPath: "/p.jpg" });
    // The age rating is not in the (shared) meta line: every country's rating is, and the browser picks the viewer's (previewMeta).
    expect(p.meta).toEqual(["1999", "2h 19m", "Drama, Mystery"]);
    expect(p.certifications).toEqual({ US: "R" });
    expect(previewMeta(p, "US")).toEqual(["1999", "2h 19m", "R", "Drama, Mystery"]);
    expect(previewMeta(p, "CA")).toEqual(["1999", "2h 19m", "Drama, Mystery"]); // no Canadian rating known: none shown (never the US one)
    expect(Object.keys(p).sort()).toEqual(["backdropPath", "certAt", "certifications", "id", "meta", "overview", "posterColor", "posterPath", "title"]);
    expect((await mod.getPreviewMe(550)).country).toBe("US");
    expect(JSON.stringify(p)).not.toMatch(/scores|tomatometer|2300000|250000/); // the public, cached payload has no scores at all
    // They come with the viewer's part (signed out too): counts stay (the browser fades scores below the minimums); Metacritic / Letterboxd are not sent.
    expect((await mod.getPreviewMe(550)).scores).toEqual({ tomatometer: { value: 79, count: 200 }, popcornmeter: { value: 96, count: 250000 }, imdb: { value: 8.8, count: 2_300_000 } });
    expect(JSON.stringify(p)).not.toMatch(/David Fincher|Actor 1|SUXWAEX2jlg|Netflix|Rules/); // no cast, director, trailer, services, tagline
  });

  it("an upcoming movie without ratings: no scores, no where-to-watch", async () => {
    await db.insert(movies).values({ tmdbId: 7, title: "Soon", sortTitle: "soon", usTheatricalDate: FUTURE });
    const p = (await mod.getPreviewPublic(7))!;
    expect((await mod.getPreviewMe(7)).scores).toBeNull();
    expect(p.meta[0]).toBe("2999");
  });

  it("a movie we don't hold: only what TMDB gives, no scores", async () => {
    h.tmdb = { id: 9, title: "Elsewhere", overview: "From TMDB.", poster_path: "/p.jpg", backdrop_path: "/b.jpg", runtime: 100, release_date: "2001-02-03", genres: [{ id: 1, name: "Drama" }], adult: false };
    const p = (await mod.getPreviewPublic(9))!;
    expect(p).toMatchObject({ id: 9, title: "Elsewhere", overview: "From TMDB." });
    expect((await mod.getPreviewMe(9)).scores).toBeNull();
    expect(previewMeta(p, "US")).toEqual(["2001", "1h 40m", "R", "Drama"]);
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
    for (const secret of ["Fay", "Vic", "secret.example", "v_user", "f_user", "hulu", "want_to_watch"]) expect(json, secret).not.toContain(secret);
    expect(mod.getPreviewPublic.length).toBe(1); // takes only the movie id: there is no way to pass a user in
  });

  it("the viewer part: signed out has the minimums from the cookie and no friends", async () => {
    await addMovie();
    h.defaults = { prefs: { services: "netflix,hulu", critics: "5" }, user: null };
    const me = await mod.getPreviewMe(550);
    expect(me.friends).toBeNull();
    expect(me.thresholds.minCritics).toBe(5);
    expect(Object.keys(me).sort()).toEqual(["country", "friends", "scores", "thresholds"]);
  });

  it("a spoiler-free account's viewer part has no scores (and its friends carry no stars); flipping the setting takes effect at once", async () => {
    await addMovie();
    for (const id of ["h", "f"]) {
      await db.insert(user).values({ id, name: id === "h" ? "Hid" : "Fay Friend", email: `${id}@x.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user`, hideRatings: id === "h" });
    }
    await db.insert(friendships).values({ requesterId: "h", addresseeId: "f", status: "accepted" });
    await db.insert(userTitles).values({ userId: "f", tmdbId: 550, status: "watched", rating: 18 });
    h.defaults = { prefs: {}, user: { id: "h" } };
    const me = await mod.getPreviewMe(550);
    expect(me.scores).toBeNull();
    expect(JSON.stringify(me)).not.toMatch(/2300000|250000|"value"|4\.5/);
    expect(me.friends).toMatchObject({ ratedCount: 0, average: null });
    await db.update(userSettings).set({ hideRatings: false }).where(eq(userSettings.userId, "h"));
    expect((await mod.getPreviewMe(550)).scores?.imdb.value).toBe(8.8);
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
    expect(me.friends).toMatchObject({ ratedCount: 2, average: 4.5 });
    expect(me.friends!.names.sort()).toEqual(["Ann", "Cy"]);
    expect(JSON.stringify(me)).not.toMatch(/Bo|Stranger|x\.example|_user/);
  });
});
