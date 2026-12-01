import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null } }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("@/lib/auth", () => ({ getAuth: () => null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/sync/run", () => ({ syncMovie: async () => {} }));
vi.mock("@/sync/tv", () => ({ syncShow: async () => {} }));

import { removeTitleAction, restoreTitleAction, setTitleStatus } from "./account-actions";

const { user, userTitles, movies, writeLimits, notifications } = schema;

describe("remove and Undo server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-remove-undo-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  const rows = async () => (await db.select().from(userTitles)) as { userId: string; tmdbId: number; status: string; rating: number | null }[];
  beforeEach(async () => {
    for (const t of [notifications, userTitles, writeLimits, movies, user]) await db.delete(t);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    await db.insert(movies).values({ tmdbId: 1, title: "One", sortTitle: "one" });
    as(null);
  });

  it("signed out: both refuse", async () => {
    expect(await removeTitleAction({ tmdbId: 1 })).toMatchObject({ ok: false, signedIn: false });
    expect(await restoreTitleAction({ undo: "x" })).toMatchObject({ ok: false, signedIn: false });
  });

  it("remove answers a token; Undo puts the row back with its rating, for the same user only", async () => {
    as("a");
    await setTitleStatus({ tmdbId: 1, status: "watched" });
    await db.update(userTitles).set({ rating: 16, review: "Nice" }).where(eq(userTitles.userId, "a"));
    const r = await removeTitleAction({ tmdbId: 1 });
    expect(r).toMatchObject({ ok: true, undo: expect.any(String), lost: ["rating", "review"] });
    expect(await rows()).toHaveLength(0);
    const undo = (r as { undo: string }).undo;

    as("b");
    expect(await restoreTitleAction({ undo })).toMatchObject({ ok: false });
    expect(await rows()).toHaveLength(0);

    as("a");
    expect(await restoreTitleAction({ undo })).toEqual({ ok: true, outcome: "restored", shelf: "watched", gained: [] });
    expect(await rows()).toMatchObject([{ userId: "a", tmdbId: 1, status: "watched", rating: 16 }]);
    expect(await restoreTitleAction({ undo: "forged.token" })).toMatchObject({ ok: false });
    expect(await restoreTitleAction({})).toMatchObject({ ok: false });
  });

  it("removing something that is on no shelf is fine and gives nothing to undo", async () => {
    as("a");
    expect(await removeTitleAction({ tmdbId: 1 })).toEqual({ ok: true });
  });

  it("an expired / invalid undo is a plain refusal, not a thrown error", async () => {
    as("a");
    const r = await restoreTitleAction({ undo: "nope" });
    expect(r).toEqual({ ok: false, signedIn: true, error: "That undo has expired." });
  });

  it("Undo after the title was re-added still works and says how it went", async () => {
    as("a");
    await setTitleStatus({ tmdbId: 1, status: "watched" });
    await db.update(userTitles).set({ rating: 16 }).where(eq(userTitles.userId, "a"));
    const undo = ((await removeTitleAction({ tmdbId: 1 })) as { undo: string }).undo;
    await setTitleStatus({ tmdbId: 1, status: "watching" });
    expect(await restoreTitleAction({ undo })).toEqual({ ok: true, outcome: "restored", shelf: "watched", gained: [] });
    expect(await rows()).toMatchObject([{ status: "watched", rating: 16 }]);
    await db.update(userTitles).set({ rating: 4 }).where(eq(userTitles.userId, "a"));
    // Undo twice: the row is back with a rating of its own now, so nothing more happens.
    expect(await restoreTitleAction({ undo })).toEqual({ ok: true, outcome: "kept", shelf: "watched", gained: [] });
    expect(await rows()).toMatchObject([{ rating: 4 }]);
  });

  describe("onlyIfBare (the one-tap toggle)", () => {
    it("removes a bare title with an Undo token", async () => {
      as("a");
      await setTitleStatus({ tmdbId: 1, status: "watching" });
      expect(await removeTitleAction({ tmdbId: 1, onlyIfBare: true })).toMatchObject({ ok: true, undo: expect.any(String) });
      expect(await rows()).toHaveLength(0);
    });

    it("refuses a title with a rating or a review: nothing is deleted, the answer is has_extras", async () => {
      as("a");
      await setTitleStatus({ tmdbId: 1, status: "watched" });
      await db.update(userTitles).set({ rating: 12 }).where(eq(userTitles.userId, "a"));
      expect(await removeTitleAction({ tmdbId: 1, onlyIfBare: true })).toMatchObject({ ok: false, signedIn: true, code: "has_extras", extras: { rating: 12, review: false } });
      await db.update(userTitles).set({ rating: null, ratedAt: null, review: "Hm", reviewVisibility: "friends", reviewCreatedAt: new Date(), reviewUpdatedAt: new Date() }).where(eq(userTitles.userId, "a"));
      expect(await removeTitleAction({ tmdbId: 1, onlyIfBare: true })).toMatchObject({ ok: false, code: "has_extras", extras: { rating: null, review: true } });
      expect(await rows()).toHaveLength(1);
      // without the flag (the menu's confirmed Remove) it deletes
      expect(await removeTitleAction({ tmdbId: 1 })).toMatchObject({ ok: true, lost: ["review"] });
      expect(await rows()).toHaveLength(0);
    });
  });

  describe("friends' review notifications", () => {
    const bundle = async () => ((await db.select().from(notifications)) as { payload: schema.FriendReviewPayload }[]).flatMap((n) => n.payload.entries.map((e) => `${e.userId}:${e.kind}:${e.tmdbId}`));
    beforeEach(async () => {
      await db.insert(notifications).values({
        userId: "b",
        type: "friend_review",
        tmdbId: 0,
        dedupeKey: "2026-01-01",
        payload: {
          entries: [
            { userId: "a", kind: "movie", tmdbId: 1, season: null, episode: null, rating: null, at: new Date().toISOString() },
            { userId: "a", kind: "movie", tmdbId: 2, season: null, episode: null, rating: null, at: new Date().toISOString() },
          ],
        },
      });
    });
    const withReview = async (visibility: "private" | "friends" | "public") => {
      as("a");
      await setTitleStatus({ tmdbId: 1, status: "watched" });
      await db.update(userTitles).set({ review: "Good", reviewVisibility: visibility, reviewCreatedAt: new Date(), reviewUpdatedAt: new Date() }).where(eq(userTitles.userId, "a"));
    };

    it("removing a title with a shared review takes it back out of friends' bundles (not other titles)", async () => {
      await withReview("friends");
      await removeTitleAction({ tmdbId: 1 });
      expect(await bundle()).toEqual(["a:movie:2"]);
    });

    it("the one-tap path never gets there with a review (it is refused), and a private review or none leaves bundles alone", async () => {
      await withReview("public");
      expect(await removeTitleAction({ tmdbId: 1, onlyIfBare: true })).toMatchObject({ ok: false, code: "has_extras" });
      expect(await bundle()).toHaveLength(2);
      await removeTitleAction({ tmdbId: 1 });
      await withReview("private");
      await removeTitleAction({ tmdbId: 1 });
      expect(await bundle()).toEqual(["a:movie:2"]);
    });

    it("Undo does not tell friends again", async () => {
      await withReview("public");
      const undo = ((await removeTitleAction({ tmdbId: 1 })) as { undo: string }).undo;
      await restoreTitleAction({ undo });
      expect(await bundle()).toEqual(["a:movie:2"]);
    });
  });
});
