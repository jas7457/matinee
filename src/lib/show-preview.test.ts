import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { previewMeta } from "./preview";
import { friendsLine, previewUrl } from "./preview";

const h = vi.hoisted(() => ({
  db: null as unknown,
  defaults: { prefs: {} as Record<string, string>, user: null as null | { id: string } },
  extras: null as unknown,
}));
vi.mock("@/db", async () => ({ get db() { return h.db; }, schema: await import("../db/schema") }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("./user-prefs", () => ({ getDefaults: async () => h.defaults }));
vi.mock("./country-db", () => ({ getCountry: async () => "US" }));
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
    h.extras = { cast: [1, 2, 3, 4, 5].map((n) => ({ id: n, name: `Actor ${n}`, character: null, profilePath: null, episodes: 10 })), studios: [], trailerKey: "SUXWAEX2jlg" };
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

  it("a show we hold: the TV meta line and overview, nothing else (the scores come with the viewer's part)", async () => {
    await addShow();
    const p = (await mod.getShowPreviewPublic(136315))!;
    expect(p).toMatchObject({ id: 136315, media: "tv", title: "The Bear", overview: "A chef." });
    expect(p.meta).toEqual(["2022–present", "4 seasons · 38 episodes"]);
    expect(p.certifications).toEqual({ US: "TV-MA" });
    expect(previewMeta(p, "US")).toEqual(["TV-MA", "2022–present", "4 seasons · 38 episodes"]);
    expect(Object.keys(p).sort()).toEqual(["backdropPath", "certAt", "certifications", "id", "media", "meta", "overview", "posterColor", "posterPath", "title"]);
    expect(JSON.stringify(p)).not.toMatch(/scores|tomatometer|470|330000/);
    // Signed out: the viewer's part carries them (raw, counts included).
    expect((await movieMod.getPreviewMe(136315, "tv")).scores).toEqual({ tomatometer: { value: 93, count: 470 }, popcornmeter: { value: 79, count: 10000 }, imdb: { value: 8.5, count: 330000 } });
    expect(JSON.stringify(p)).not.toMatch(/Storer|Actor 1|FX|Hulu|abcdefghijk|Back for seconds/); // no creators, cast, network, services, trailer, tagline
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
    expect(me).toMatchObject({ friends: expect.anything() });
    expect(me.friends).toMatchObject({ ratedCount: 1, names: ["fr"] });
    expect(friendsLine(me.friends)).toBe("fr rated it");
    // Signed out: nothing of anyone.
    h.defaults = { prefs: {}, user: null };
    expect(await movieMod.getPreviewMe(136315, "tv")).toMatchObject({ friends: null });
  });

  it("a spoiler-free account's viewer part has no scores; the public payload never had them", async () => {
    await addShow();
    await db.insert(user).values({ id: "hid", name: "Hid", email: "hid@example.com" });
    await db.insert(userSettings).values({ userId: "hid", handle: "hid_h", hideRatings: true });
    h.defaults = { prefs: {}, user: { id: "hid" } };
    const me = await movieMod.getPreviewMe(136315, "tv");
    expect(me.scores).toBeNull();
    expect(JSON.stringify(me)).not.toMatch(/470|330000|93/);
    await db.update(userSettings).set({ hideRatings: false }).where(eq(userSettings.userId, "hid"));
    expect((await movieMod.getPreviewMe(136315, "tv")).scores).not.toBeNull();
  });

  it("preview keys: a movie's id, or minus a show's, pick the route", () => {
    expect(previewUrl(550)).toBe("/api/movie-preview/550");
    expect(previewUrl(550, "/me")).toBe("/api/movie-preview/550/me");
    expect(previewUrl(-136315)).toBe("/api/show-preview/136315");
    expect(previewUrl(-136315, "/me")).toBe("/api/show-preview/136315/me");
  });
});
