import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { removeTitle, restoreTitle, setRating, setReview, setStatus } from "./titles";
import { signRemovedTitle, UNDO_TTL_MS, verifyRemovedTitle } from "./title-undo";

const { movies, shows, userTitles, userNotInterested, user, writeLimits } = schema;
const SECRET = "test-secret-test-secret-test-secret";

describe("remove + exact Undo (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-undo-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
  });
  const noFetch = vi.fn(async () => {});
  const row = async (userId: string, id: number, media: "movie" | "tv" = "movie") =>
    (await db.select().from(userTitles).where(and(eq(userTitles.userId, userId), eq(userTitles.tmdbId, id), eq(userTitles.mediaType, media))))[0];

  beforeEach(async () => {
    await db.delete(userNotInterested);
    await db.delete(userTitles);
    await db.delete(writeLimits);
    await db.delete(user);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
    await db.insert(movies).values({ tmdbId: 1, title: "M1", sortTitle: "m1" }).onConflictDoNothing();
    await db.insert(shows).values({ tmdbId: 9, name: "S9", sortName: "s9" }).onConflictDoNothing();
  });

  it("removing answers the deleted row; removing again answers nothing", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    const gone = await removeTitle(db, "a", { tmdbId: 1 });
    expect(gone).toMatchObject({ tmdbId: 1, status: "want_to_watch" });
    expect(await row("a", 1)).toBeUndefined();
    expect(await removeTitle(db, "a", { tmdbId: 1 })).toBeUndefined();
  });

  it("Undo puts the row back exactly: shelf, every date, availability, notified, rating and review", async () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const t1 = new Date("2026-01-05T12:30:00Z");
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch, t0);
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch, t1);
    await setRating(db, "a", { tmdbId: 1, rating: 18 }, noFetch, new Date("2026-01-06T00:00:00Z"));
    await setReview(db, "a", { tmdbId: 1, text: "Loved it", visibility: "public" }, noFetch, new Date("2026-01-07T00:00:00Z"));
    await db.update(userTitles).set({ notifiedAt: new Date("2026-01-02T00:00:00Z"), availableAtAdd: true }).where(eq(userTitles.userId, "a"));
    const before = await row("a", 1);

    const gone = await removeTitle(db, "a", { tmdbId: 1 });
    const token = signRemovedTitle(SECRET, "a", gone!);
    expect(await row("a", 1)).toBeUndefined();
    const restored = verifyRemovedTitle(SECRET, "a", token);
    expect(restored).not.toBeNull();
    expect(await restoreTitle(db, "a", restored!)).toBe(true);
    const after = await row("a", 1);
    expect({ ...after, updatedAt: null }).toEqual({ ...before, updatedAt: null });
  });

  it("a show restores with its status; episode progress was never touched by the removal", async () => {
    await setStatus(db, "a", { tmdbId: 9, mediaType: "tv", status: "stopped" }, noFetch);
    await db.insert(schema.userEpisodeWatches).values({ userId: "a", showId: 9, seasonNumber: 1, episodeNumber: 1 }).onConflictDoNothing();
    const gone = await removeTitle(db, "a", { tmdbId: 9, mediaType: "tv" });
    expect(await db.select().from(schema.userEpisodeWatches).where(eq(schema.userEpisodeWatches.userId, "a"))).toHaveLength(1);
    expect(await restoreTitle(db, "a", verifyRemovedTitle(SECRET, "a", signRemovedTitle(SECRET, "a", gone!))!)).toBe(true);
    expect(await row("a", 9, "tv")).toMatchObject({ status: "stopped" });
    expect(await db.select().from(schema.userEpisodeWatches).where(eq(schema.userEpisodeWatches.userId, "a"))).toHaveLength(1);
  });

  it("a shelf row that exists meanwhile is left alone", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch);
    const gone = await removeTitle(db, "a", { tmdbId: 1 });
    await setStatus(db, "a", { tmdbId: 1, status: "watching" }, noFetch);
    expect(await restoreTitle(db, "a", verifyRemovedTitle(SECRET, "a", signRemovedTitle(SECRET, "a", gone!))!)).toBe(false);
    expect((await row("a", 1)).status).toBe("watching");
  });

  it("restoring Want to watch ends Not interested, like putting it there does", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    const gone = await removeTitle(db, "a", { tmdbId: 1 });
    await db.insert(userNotInterested).values({ userId: "a", mediaType: "movie", tmdbId: 1 });
    await restoreTitle(db, "a", verifyRemovedTitle(SECRET, "a", signRemovedTitle(SECRET, "a", gone!))!);
    expect(await db.select().from(userNotInterested)).toHaveLength(0);
  });
});

describe("the Undo token", () => {
  const base = {
    userId: "a",
    mediaType: "movie" as const,
    tmdbId: 5,
    status: "watched" as const,
    addedAt: new Date("2026-01-01T00:00:00Z"),
    statusChangedAt: new Date("2026-01-02T00:00:00Z"),
    watchedAt: new Date("2026-01-02T00:00:00Z"),
    availableAtAdd: false,
    notifiedAt: null,
    rating: 12,
    ratedAt: new Date("2026-01-03T00:00:00Z"),
    review: "ok",
    reviewVisibility: "friends" as const,
    reviewCreatedAt: new Date("2026-01-03T00:00:00Z"),
    reviewUpdatedAt: new Date("2026-01-03T00:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-03T00:00:00Z"),
  };
  const now = new Date("2026-02-01T00:00:00Z");

  it("round-trips the row", () => {
    const r = verifyRemovedTitle(SECRET, "a", signRemovedTitle(SECRET, "a", base, now), now);
    expect(r).toMatchObject({ tmdbId: 5, status: "watched", rating: 12, review: "ok", userId: "a" });
    expect(r?.addedAt).toEqual(base.addedAt);
  });

  it("refuses another user, a wrong secret, an expired or tampered token, and garbage", () => {
    const t = signRemovedTitle(SECRET, "a", base, now);
    expect(verifyRemovedTitle(SECRET, "b", t, now)).toBeNull();
    expect(verifyRemovedTitle("other-secret-other-secret-other-secret", "a", t, now)).toBeNull();
    expect(verifyRemovedTitle(SECRET, "a", t, new Date(now.getTime() + UNDO_TTL_MS + 1))).toBeNull();
    const [payload, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), u: "b" })).toString("base64url");
    expect(verifyRemovedTitle(SECRET, "b", `${forged}.${mac}`, now)).toBeNull();
    for (const bad of [undefined, null, 5, "", "x", "a.b", {}, "a".repeat(30_000)]) expect(verifyRemovedTitle(SECRET, "a", bad, now)).toBeNull();
  });

  it("refuses a validly signed row that breaks the rules (Stopped for a movie)", () => {
    expect(verifyRemovedTitle(SECRET, "a", signRemovedTitle(SECRET, "a", { ...base, status: "stopped" }, now), now)).toBeNull();
  });
});
