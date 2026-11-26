import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { friendsLine, previewUrl } from "./preview";

const h = vi.hoisted(() => ({
  db: null as unknown,
  defaults: { prefs: {} as Record<string, string>, user: null as null | { id: string } },
  extras: null as unknown,
}));
vi.mock("@/db", async () => ({ get db() { return h.db; }, schema: await import("../db/schema") }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("./user-prefs", () => ({ getDefaults: async () => h.defaults }));
vi.mock("./tmdb-show-extras", () => ({ getShowExtras: async () => h.extras }));

const { shows, showRatings, providers, services, showAvailability, user, userSettings, userTitles, friendships, writeLimits } = schema;

describe("show preview data (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  let mod: typeof import("./show-preview");
  let movieMod: typeof import("./movie-preview");
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-showpreview-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
    mod = await import("./show-preview");
    movieMod = await import("./movie-preview");
  });

  beforeEach(async () => {
    for (const t of [friendships, userTitles, writeLimits, userSettings, user, showAvailability, showRatings, shows, providers, services]) await db.delete(t);
    h.extras = { cast: [1, 2, 3, 4, 5].map((n) => ({ id: n, name: `Actor ${n}`, character: null, profilePath: null, episodes: 10 })), studios: [], homepage: null, trailerKey: "SUXWAEX2jlg" };
    h.defaults = { prefs: {}, user: null };
    await db.insert(services).values({ key: "hulu", name: "Hulu", sortOrder: 1 });
    await db.insert(providers).values({ id: 15, name: "Hulu", serviceKey: "hulu" });
  });

  const addShow = async (over: Record<string, unknown> = {}, onService = true) => {
    await db.insert(shows).values({
      tmdbId: 136315, name: "The Bear", sortName: "bear", overview: "A chef.", tagline: "Back for seconds.", status: "Returning Series", firstAirDate: "2022-06-23", lastAirDate: "2025-06-25",
      numberOfSeasons: 4, numberOfEpisodes: 38, episodeRunTime: 62, contentRating: "TV-MA", latestSeasonNumber: 4, latestSeasonAirDate: "2025-06-25", trailerKey: "abcdefghijk",
      createdBy: [{ id: 7, name: "Christopher Storer" }, { id: 8, name: "Second" }, { id: 9, name: "Third" }], networks: [{ id: 1, name: "FX", logo: null, service: null }],
      isListed: true, isAvailable: onService, posterColor: "#334455", ...over,
    });
    await db.insert(showRatings).values({ showId: 136315, rtCritic: 93, rtCriticCount: 470, rtAudience: 79, rtAudienceCount: 10000, imdbRating: 8.5, imdbVotes: 330000, metacritic: 83, metacriticCount: 40 });
    if (onService) await db.insert(showAvailability).values({ showId: 136315, providerId: 15, type: "flatrate" });
  };

  it("a show we hold: TV facts (years, seasons, run line, network, creators), cast, scores, services", async () => {
    await addShow();
    const p = (await mod.getShowPreviewPublic(136315))!;
    expect(p).toMatchObject({ id: 136315, media: "tv", known: true, title: "The Bear", year: 2022, trailerKey: "abcdefghijk", network: "FX", status: "streaming", arrival: null });
    expect(p.meta).toEqual(["TV-MA", "2022–present", "4 seasons · 38 episodes"]);
    expect(p.creators).toEqual(["Christopher Storer", "Second"]); // trimmed to two
    expect(p.cast).toEqual(["Actor 1", "Actor 2", "Actor 3"]);
    expect(p.scores).toMatchObject({ tomatometer: { value: 93, count: 470 }, metacritic: { value: 83 }, letterboxd: { value: null } });
    expect(p.where.flatMap((g) => g.services.map((s) => s.key))).toEqual(["hulu"]);
    expect(p.runLine).toBeTruthy();
  });

  it("an announced season on a show that isn't on a service reads as coming (with its date)", async () => {
    await addShow({ nextSeasonNumber: 5, nextSeasonAirDate: "2999-12-05", isAvailable: false }, false);
    const p = (await mod.getShowPreviewPublic(136315))!;
    expect(p.status).toBe("coming");
    expect(p.arrival).toBe("Season 5 premieres Dec 5, 2999");
  });

  it("unknown and adult shows are null; nothing of the viewer is in the public payload", async () => {
    expect(await mod.getShowPreviewPublic(1)).toBeNull();
    await addShow({ adult: true });
    expect(await mod.getShowPreviewPublic(136315)).toBeNull();
    await db.update(shows).set({ adult: false });
    const text = JSON.stringify(await mod.getShowPreviewPublic(136315));
    expect(text).not.toMatch(/friends|signedIn|thresholds/);
  });

  it("the viewer's part reads TV shelves only: a friend's movie with the same id doesn't count", async () => {
    await addShow();
    for (const id of ["me", "fr"]) {
      await db.insert(user).values({ id, name: `${id} Person`, email: `${id}@example.com` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_h` });
    }
    await db.insert(friendships).values({ requesterId: "me", addresseeId: "fr", status: "accepted" });
    // The friend rated a MOVIE with the same id; nothing for the show yet.
    await db.insert(userTitles).values({ userId: "fr", mediaType: "movie", tmdbId: 136315, status: "watched", rating: 20 });
    h.defaults = { prefs: { services: "hulu" }, user: { id: "me" } };
    expect((await movieMod.getPreviewMe(136315, "tv")).friends).toBeNull();
    await db.insert(userTitles).values({ userId: "fr", mediaType: "tv", tmdbId: 136315, status: "stopped", rating: 16 });
    const me = await movieMod.getPreviewMe(136315, "tv");
    expect(me).toMatchObject({ signedIn: true, services: ["hulu"] });
    expect(me.friends).toMatchObject({ ratedCount: 1, names: ["fr"] });
    expect(friendsLine(me.friends)).toContain("rated it");
    // Signed out: nothing of anyone.
    h.defaults = { prefs: {}, user: null };
    expect(await movieMod.getPreviewMe(136315, "tv")).toMatchObject({ signedIn: false, friends: null });
  });

  it("preview keys: a movie's id, or minus a show's, pick the route", () => {
    expect(previewUrl(550)).toBe("/api/movie-preview/550");
    expect(previewUrl(550, "/me")).toBe("/api/movie-preview/550/me");
    expect(previewUrl(-136315)).toBe("/api/show-preview/136315");
    expect(previewUrl(-136315, "/me")).toBe("/api/show-preview/136315/me");
  });
});
