import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { checkRate, RateLimitError, WRITE_LIMITS } from "./rate-limit";
import { checkHandle, ensureHandle, getHandleState, handleFromName, saveDefaultPrefs, saveSettings, saveWelcome } from "./profile";
import { loadActivity } from "./activity";
import { getTitle, removeTitle, setRating, setReview, setStatus, shelfCounts } from "./titles";
import { cleanLine, cleanMultiline, displayName, handle, reviewText } from "./validation";

const { movies, userTitles, user, writeLimits } = schema;
const T = { minCritics: 0, minAudience: 0, minVotes: 0 };

describe("shelves, ratings, reviews (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-titles-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
  });
  const noFetch = vi.fn(async () => {});
  const addMovie = (tmdbId: number, isAvailable = false) =>
    db.insert(movies).values({ tmdbId, title: `Movie ${tmdbId}`, sortTitle: `movie ${tmdbId}`, isAvailable }).onConflictDoNothing();

  beforeEach(async () => {
    await db.delete(userTitles);
    await db.delete(writeLimits);
    await db.delete(schema.userSettings);
    await db.delete(user);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
    await addMovie(1);
    await addMovie(2, true);
    noFetch.mockClear();
  });

  const row = async (userId: string, id: number) => (await db.select().from(userTitles).where(and(eq(userTitles.userId, userId), eq(userTitles.tmdbId, id))))[0];

  it("one status per user and title; moving keeps added_at, sets watched_at only on watched", async () => {
    const t0 = new Date("2026-01-01T00:00:00Z");
    const t1 = new Date("2026-01-02T00:00:00Z");
    const t2 = new Date("2026-01-03T00:00:00Z");
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch, t0);
    await setStatus(db, "a", { tmdbId: 1, status: "watching" }, noFetch, t1);
    let r = await row("a", 1);
    expect(r).toMatchObject({ status: "watching", watchedAt: null });
    expect(r.addedAt).toEqual(t0);
    expect(r.statusChangedAt).toEqual(t1);
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch, t2);
    r = await row("a", 1);
    expect(r.watchedAt).toEqual(t2);
    expect(await db.select().from(userTitles)).toHaveLength(1);
    expect(await shelfCounts(db, "a")).toEqual({ want_to_watch: 0, watching: 0, watched: 1, stopped: 0 });
    // same status again: nothing changes
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch, new Date());
    expect((await row("a", 1)).statusChangedAt).toEqual(t2);
  });

  it("back to 'want to watch' re-arms the notification only for what isn't streamable now", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    await db.update(userTitles).set({ notifiedAt: new Date() });
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch);
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    expect(await row("a", 1)).toMatchObject({ notifiedAt: null, availableAtAdd: false });
    await setStatus(db, "a", { tmdbId: 2, status: "watched" }, noFetch);
    await setStatus(db, "a", { tmdbId: 2, status: "want_to_watch" }, noFetch);
    expect(await row("a", 2)).toMatchObject({ availableAtAdd: true });
  });

  it("ratings: quarter stars 1..20 at any time; rating an unshelved movie adds it to watched; clearing keeps the shelf", async () => {
    await setRating(db, "a", { tmdbId: 1, rating: 17 }, noFetch); // 4.25 stars, not shelved before
    expect(await row("a", 1)).toMatchObject({ status: "watched", rating: 17 });
    await setStatus(db, "a", { tmdbId: 2, status: "want_to_watch" }, noFetch);
    await setRating(db, "a", { tmdbId: 2, rating: 1 }, noFetch); // while on want to watch: stays there
    expect(await row("a", 2)).toMatchObject({ status: "want_to_watch", rating: 1 });
    await setRating(db, "a", { tmdbId: 2, rating: null }, noFetch);
    expect(await row("a", 2)).toMatchObject({ status: "want_to_watch", rating: null });
    // clearing a rating on something not shelved creates nothing
    await setRating(db, "a", { tmdbId: 999, rating: null }, noFetch);
    expect(await db.select().from(userTitles)).toHaveLength(2);
  });

  it("rejects bad ratings, statuses, ids and media types", async () => {
    for (const rating of [0, 21, 4.5, -1, "3", Number.NaN]) await expect(setRating(db, "a", { tmdbId: 1, rating }, noFetch)).rejects.toThrow();
    await expect(setStatus(db, "a", { tmdbId: 1, status: "owned" }, noFetch)).rejects.toThrow();
    await expect(setStatus(db, "a", { tmdbId: 1, status: "want_to_watch; drop table user_titles" }, noFetch)).rejects.toThrow();
    await expect(setStatus(db, "a", { tmdbId: -5, status: "watched" }, noFetch)).rejects.toThrow();
    await expect(setStatus(db, "a", { tmdbId: 1.5, status: "watched" }, noFetch)).rejects.toThrow();
    await expect(setStatus(db, "a", { tmdbId: 1, mediaType: "tv", status: "watched" }, noFetch)).rejects.toThrow();
    await expect(setStatus(db, "a", null, noFetch)).rejects.toThrow();
    expect(await db.select().from(userTitles)).toHaveLength(0);
    // the database refuses out-of-range ratings too
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch);
    await expect(db.update(userTitles).set({ rating: 21 })).rejects.toThrow();
  });

  it("reviews: write, edit (created stays, updated moves), delete; reviewing an unshelved movie adds it to watched", async () => {
    const t0 = new Date("2026-02-01T00:00:00Z");
    const t1 = new Date("2026-02-05T00:00:00Z");
    await setReview(db, "a", { tmdbId: 1, text: "  Loved it.\r\n\r\n\r\n\r\nTwice.  " }, noFetch, t0);
    let r = await row("a", 1);
    expect(r).toMatchObject({ status: "watched", review: "Loved it.\n\nTwice.", reviewVisibility: "friends" });
    await setReview(db, "a", { tmdbId: 1, text: "Better on rewatch", visibility: "private" }, noFetch, t1);
    r = await row("a", 1);
    expect(r).toMatchObject({ review: "Better on rewatch", reviewVisibility: "private" });
    expect(r.reviewCreatedAt).toEqual(t0);
    expect(r.reviewUpdatedAt).toEqual(t1);
    await setReview(db, "a", { tmdbId: 1, text: "   " }, noFetch); // whitespace only = delete
    expect(await row("a", 1)).toMatchObject({ review: null, reviewCreatedAt: null, reviewUpdatedAt: null, status: "watched" });
    expect((await getTitle(db, "a", 1))?.review).toBeNull();
  });

  it("rejects over-long reviews and unknown visibility", async () => {
    await expect(setReview(db, "a", { tmdbId: 1, text: "x".repeat(5001) }, noFetch)).rejects.toThrow();
    await expect(setReview(db, "a", { tmdbId: 1, text: "ok", visibility: "everyone-on-the-internet" }, noFetch)).rejects.toThrow();
    await setReview(db, "a", { tmdbId: 1, text: "x".repeat(5000) }, noFetch);
    expect((await row("a", 1)).review).toHaveLength(5000);
  });

  it("a user cannot read or change another user's status, rating or review", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch);
    await setRating(db, "a", { tmdbId: 1, rating: 20 }, noFetch);
    await setReview(db, "a", { tmdbId: 1, text: "mine" }, noFetch);
    const before = await row("a", 1);

    // "b" acts on the same movie id: only b's own rows are touched (the user id comes from the session, never from input)
    await setStatus(db, "b", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    await setRating(db, "b", { tmdbId: 1, rating: 2 }, noFetch);
    await setReview(db, "b", { tmdbId: 1, text: "b's words" }, noFetch);
    await removeTitle(db, "b", { tmdbId: 1 });
    // extra, smuggled fields are ignored (no user id can be passed)
    await setRating(db, "b", { tmdbId: 1, rating: 3, userId: "a" }, noFetch);
    await setRating(db, "b", { tmdbId: 1, rating: null, userId: "a" }, noFetch);
    await removeTitle(db, "b", { tmdbId: 1, userId: "a" });

    expect(await row("a", 1)).toEqual(before);
    expect(await getTitle(db, "b", 1)).toBeNull();
    expect((await loadActivity(db, "b", "b", T, { country: "US" })).filter((e) => e.status === "watched").length).toBe(0);
    expect((await loadActivity(db, "a", "a", T, { country: "US" })).filter((e) => e.status === "watched").length).toBe(1);
  });

  it("the shelf lists most recently moved first", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch, new Date("2026-03-01T00:00:00Z"));
    await setStatus(db, "a", { tmdbId: 2, status: "watched" }, noFetch, new Date("2026-03-02T00:00:00Z"));
    expect((await loadActivity(db, "a", "a", T, { country: "US" })).filter((e) => e.status === "watched").map((e) => e.tmdbId)).toEqual([2, 1]);
  });

  it("deleting the user deletes shelves, ratings and reviews", async () => {
    await setReview(db, "b", { tmdbId: 1, text: "gone soon" }, noFetch);
    await db.delete(user).where(eq(user.id, "b"));
    expect(await db.select().from(userTitles)).toHaveLength(0);
  });

  it("write rate limit: over the per-minute limit throws, a new minute starts fresh, other users are unaffected", async () => {
    const now = new Date("2026-04-01T12:00:10Z");
    for (let i = 0; i < WRITE_LIMITS.review; i++) await checkRate(db, "a", "review", now);
    await expect(checkRate(db, "a", "review", now)).rejects.toBeInstanceOf(RateLimitError);
    await checkRate(db, "b", "review", now);
    await checkRate(db, "a", "review", new Date("2026-04-01T12:01:05Z"));
    await checkRate(db, "a", "write", now); // another bucket
  });

  it("handles: generated from the name, unique, never reserved; settings validate and reject taken handles", async () => {
    expect(handleFromName("Ada Lovelace")).toBe("ada_lovelace");
    expect(handleFromName("Zoë Ångström")).toBe("zoe_angstrom");
    expect(handleFromName("日本語")).toMatch(/^[a-z0-9_]{3,20}$/);
    expect(handleFromName("Admin")).not.toBe("admin");
    const h1 = await ensureHandle(db, "a", "Same Name");
    const h2 = await ensureHandle(db, "b", "Same Name");
    expect(h1).toBe("same_name");
    expect(h2).not.toBe(h1);
    expect(h2).toMatch(/^[a-z0-9_]{3,20}$/);
    expect(await ensureHandle(db, "a", "Other")).toBe(h1); // stable

    const ok = { services: ["netflix"], languages: ["en"], minCritics: 20, minAudience: 500, minVotes: 1000 };
    expect(await saveSettings(db, "b", { ...ok, handle: h1 })).toEqual({ ok: false, errors: { handle: "That username is taken" } });
    expect(await saveSettings(db, "b", { ...ok, handle: "admin" })).toMatchObject({ ok: false, errors: { handle: expect.any(String) } });
    expect(await saveSettings(db, "b", { ...ok, handle: "no" })).toMatchObject({ ok: false });
    expect(await saveSettings(db, "b", { ...ok, handle: "has space" })).toMatchObject({ ok: false });
    expect(await saveSettings(db, "b", { ...ok, name: "x".repeat(51) })).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
    expect(await saveSettings(db, "b", { ...ok, name: "   " })).toMatchObject({ ok: false });
    expect(await saveSettings(db, "b", { ...ok, services: ["net flix; drop table"] })).toMatchObject({ ok: false });
    expect(await saveSettings(db, "b", { ...ok, minCritics: -1 })).toMatchObject({ ok: false });
    expect(await saveSettings(db, "b", { ...ok, name: "  Bea\u202E  Mills ", handle: "Bea_Mills" })).toEqual({ ok: true });
    const [u] = await db.select().from(user).where(eq(user.id, "b"));
    expect(u.name).toBe("Bea Mills");
    expect((await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, "b")))[0]).toMatchObject({ handle: "bea_mills", services: ["netflix"] });

    // Default "Released" range: stored when it isn't the built-in, NULL for the built-in, unchanged when omitted, junk refused.
    const released = async () => (await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, "b")))[0].released;
    expect(await released()).toBeNull();
    expect(await saveSettings(db, "b", { ...ok, released: "2000-" })).toEqual({ ok: true });
    expect(await released()).toBe("2000-");
    expect(await saveSettings(db, "b", ok)).toEqual({ ok: true }); // omitted = unchanged
    expect(await released()).toBe("2000-");
    expect(await saveSettings(db, "b", { ...ok, released: "2010-2000" })).toEqual({ ok: true });
    expect(await released()).toBe("2000-2010");
    expect(await saveSettings(db, "b", { ...ok, released: "'; drop table movies; --" })).toMatchObject({ ok: false, errors: { released: expect.any(String) } });
    expect(await released()).toBe("2000-2010");
    expect(await saveSettings(db, "b", { ...ok, released: "this-year" })).toEqual({ ok: true }); // a preset is stored as the preset
    expect(await released()).toBe("this-year");
    expect(await saveSettings(db, "b", { ...ok, released: "all" })).toEqual({ ok: true }); // the built-in (any year) = not set
    expect(await released()).toBeNull();
    // "Save as default" on the page: the range comes along, and going back to the built-in clears it.
    await saveDefaultPrefs(db, "b", { released: "last-5" });
    expect(await released()).toBe("last-5");
    await saveDefaultPrefs(db, "b", { lang: "en" });
    expect(await released()).toBeNull();
    // The review-count minimums: unset ones are stored as the built-ins (5 / 100 / 500); a value the user picked (even the old 20 / 500 / 1,000) is kept as chosen.
    const mins = async () => { const [r] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, "b")); return [r.minCritics, r.minAudience, r.minVotes]; };
    expect(await mins()).toEqual([5, 100, 500]);
    await saveDefaultPrefs(db, "b", { critics: "20", audience: "500", votes: "1000" });
    expect(await mins()).toEqual([20, 500, 1000]);
  });

  describe("choosing a username", () => {
    it("checkHandle: format, reserved, taken, yours; a reserved handle the owner already has stays theirs", async () => {
      await ensureHandle(db, "a", "Ada Lovelace");
      expect(await checkHandle(db, "b", "ada_lovelace")).toMatchObject({ status: "taken" });
      expect(await checkHandle(db, "a", "ADA_lovelace")).toEqual({ status: "yours", handle: "ada_lovelace" });
      expect(await checkHandle(db, "b", "@Bea_99")).toEqual({ status: "available", handle: "bea_99" });
      expect(await checkHandle(db, "b", "admin")).toMatchObject({ status: "reserved" });
      for (const bad of ["ab", "has space", "x".repeat(21), "dot.name", "émile", "<script>", 42, null]) expect(await checkHandle(db, "b", bad)).toMatchObject({ status: "invalid" });
      // The owner was given a reserved handle directly in the database: "yours" for them, reserved for everyone else.
      await db.update(schema.userSettings).set({ handle: "matinee" }).where(eq(schema.userSettings.userId, "a"));
      expect(await checkHandle(db, "a", "matinee")).toMatchObject({ status: "yours" });
      expect(await checkHandle(db, "b", "matinee")).toMatchObject({ status: "reserved" });
      const ok = { services: [], languages: ["en"], minCritics: 20, minAudience: 500, minVotes: 1000 };
      expect(await saveSettings(db, "a", { ...ok, handle: "matinee" })).toEqual({ ok: true });
      expect(await saveSettings(db, "b", { ...ok, handle: "matinee" })).toMatchObject({ ok: false, errors: { handle: "That username is reserved" } });
    });

    it("saveWelcome: picks name + username once and marks it chosen; refuses taken/invalid", async () => {
      await ensureHandle(db, "a", "Ada Lovelace");
      await ensureHandle(db, "b", "Bea Mills");
      expect(await getHandleState(db, "b")).toEqual({ handle: "bea_mills", chosen: false });
      expect(await saveWelcome(db, "b", { name: "Bea", handle: "ada_lovelace" })).toEqual({ ok: false, errors: { handle: "That username is taken" } });
      expect(await saveWelcome(db, "b", { name: "Bea", handle: "a b" })).toMatchObject({ ok: false, errors: { handle: expect.any(String) } });
      expect(await saveWelcome(db, "b", { name: "  ", handle: "bea" })).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
      expect(await saveWelcome(db, "b", { name: "Bea\u202E M", handle: "@Bea" })).toEqual({ ok: true });
      expect(await getHandleState(db, "b")).toEqual({ handle: "bea", chosen: true });
      expect((await db.select().from(user).where(eq(user.id, "b")))[0].name).toBe("Bea M");
      // Keeping the suggested handle counts as choosing it.
      expect(await saveWelcome(db, "a", { name: "Ada", handle: "ada_lovelace" })).toEqual({ ok: true });
      expect(await getHandleState(db, "a")).toEqual({ handle: "ada_lovelace", chosen: true });
      // A user with no settings row yet.
      await db.insert(user).values({ id: "c", name: "c", email: "c@example.com" });
      expect(await saveWelcome(db, "c", { name: "Cy", handle: "cy_123" })).toEqual({ ok: true });
      expect(await getHandleState(db, "c")).toEqual({ handle: "cy_123", chosen: true });
    });
  });
});

describe("input cleaning and XSS", () => {
  const payloads = [
    `<script>alert(1)</script>`,
    `"><img src=x onerror=alert(1)>`,
    `<svg/onload=alert(1)>`,
    `javascript:alert(1)`,
    `[click](javascript:alert(1))`,
    `</textarea><script>alert(1)</script>`,
  ];

  it("payloads in reviews and names are stored as text and render escaped, never as elements", () => {
    for (const p of payloads) {
      const review = reviewText.parse(p);
      const name = displayName.parse(p);
      expect(review).toBe(p); // plain text is kept verbatim (it is escaped on output, not mangled on input)
      const html = renderToStaticMarkup(createElement("p", { className: "whitespace-pre-wrap" }, review, createElement("b", null, name)));
      expect(html).not.toMatch(/<script|<img|<svg/i);
      if (p.includes("<")) expect(html).toContain("&lt;");
      expect(html).not.toContain("href=");
      expect(html.toLowerCase()).not.toContain("onerror=\"");
    }
  });

  it("strips control, zero-width and direction-override characters; normalizes to NFC; keeps line breaks and emoji", () => {
    expect(cleanLine("a\u0000b\u0007c\u202Ed\u200Be\uFEFFf")).toBe("abcdef");
    expect(cleanLine("  two\n lines\tand   spaces ")).toBe("two lines and spaces");
    expect(cleanLine("e\u0301")).toBe("\u00e9"); // NFC
    expect(cleanMultiline("a\r\nb\u2028c\u0000\n\n\n\nd")).toBe("a\nb\nc\n\nd");
    expect(cleanMultiline("👨‍👩‍👧 family")).toBe("👨‍👩‍👧 family"); // ZWJ sequences survive
    expect(cleanLine("\ud800 lone")).not.toContain("\ud800");
  });

  it("handle rules", () => {
    expect(handle.parse(" Movie_Fan_1 ")).toBe("movie_fan_1");
    for (const bad of ["ab", "a".repeat(21), "has-dash", "with space", "émile", "ADMIN", "settings", "<script>"]) expect(handle.safeParse(bad).success).toBe(false);
  });
});
