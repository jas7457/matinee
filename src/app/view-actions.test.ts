import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null } }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("@/lib/user-prefs", () => ({ getDefaults: async () => ({ prefs: {}, user: h.session }) }));

import { deleteViewAction, makeListFromViewAction, markViewSeenAction, moveViewAction, pinViewAction, renameViewAction, saveViewAction, updateViewAction, viewStatsAction } from "./view-actions";
import { WRITE_LIMITS } from "@/lib/rate-limit";
import { LIST_LIMITS } from "@/lib/list-validation";

const { user, savedViews, writeLimits, lists, listItems, movies } = schema;

describe("saved view server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-view-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    await db.delete(writeLimits);
    await db.delete(movies);
    await db.delete(user);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    as(null);
  });
  const input = { scope: "home", name: "Netflix 80%+", params: { services: "netflix", rt: "80" } };

  it("signed out: every action refuses and changes nothing", async () => {
    const refused = { ok: false, signedIn: false };
    expect(await saveViewAction(input)).toMatchObject(refused);
    expect(await renameViewAction({ id: crypto.randomUUID(), name: "x" })).toMatchObject(refused);
    expect(await updateViewAction({ id: crypto.randomUUID(), params: {} })).toMatchObject(refused);
    expect(await deleteViewAction({ id: crypto.randomUUID() })).toMatchObject(refused);
    expect(await moveViewAction({ id: crypto.randomUUID(), direction: "up" })).toMatchObject(refused);
    expect(await pinViewAction({ id: crypto.randomUUID(), pinned: true })).toMatchObject(refused);
    expect(await markViewSeenAction({ id: crypto.randomUUID() })).toMatchObject(refused);
    expect(await viewStatsAction({ ids: [] })).toMatchObject(refused);
    expect(await makeListFromViewAction({ id: crypto.randomUUID() })).toMatchObject(refused);
    expect(await db.select().from(savedViews)).toHaveLength(0);
    expect(await db.select().from(lists)).toHaveLength(0);
  });

  it("the owner comes from the session; a smuggled userId is ignored; bad input is a clean error", async () => {
    as("a");
    const r = await saveViewAction({ ...input, userId: "b" });
    expect(r).toMatchObject({ ok: true, view: { name: "Netflix 80%+" } });
    const [row] = await db.select().from(savedViews);
    expect(row.userId).toBe("a");
    for (const bad of [null, 5, {}, { ...input, scope: "x" }, { ...input, name: "" }, { ...input, name: "x".repeat(41) }]) {
      expect(await saveViewAction(bad)).toMatchObject({ ok: false, signedIn: true });
    }
    expect(await saveViewAction(input)).toMatchObject({ ok: false, code: "duplicate" });
    expect(await db.select().from(savedViews)).toHaveLength(1);
  });

  it("acting on someone else's view is 'not found', and nothing changes", async () => {
    as("a");
    const r = await saveViewAction(input);
    if (!r.ok) throw new Error("save failed");
    as("b");
    expect(await renameViewAction({ id: r.view.id, name: "Mine now" })).toMatchObject({ ok: false, code: "notfound" });
    expect(await deleteViewAction({ id: r.view.id })).toMatchObject({ ok: false, code: "notfound" });
    expect((await db.select().from(savedViews))[0].name).toBe("Netflix 80%+");
  });

  it("rate limited: the 31st change in a minute is refused", async () => {
    as("a");
    let last;
    for (let i = 0; i <= WRITE_LIMITS.views; i++) last = await saveViewAction({ ...input, name: `V${i % 15}`, replace: true });
    expect(last).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/too many/i) });
  });

  it("pin and mark-seen act on my own lists only; bad ids are clean errors", async () => {
    as("a");
    const r = await saveViewAction(input);
    if (!r.ok) throw new Error("save failed");
    expect(await pinViewAction({ id: r.view.id, pinned: true, userId: "b" })).toMatchObject({ ok: true, view: { pinned: true } });
    expect(await markViewSeenAction({ id: r.view.id })).toMatchObject({ ok: true });
    for (const bad of [null, {}, { id: "x", pinned: true }, { id: r.view.id, pinned: "yes" }]) expect(await pinViewAction(bad)).toMatchObject({ ok: false, signedIn: true });
    as("b");
    expect(await pinViewAction({ id: r.view.id, pinned: false })).toMatchObject({ ok: false, code: "notfound" });
    expect(await markViewSeenAction({ id: r.view.id })).toMatchObject({ ok: false, code: "notfound" });
    expect((await db.select().from(savedViews))[0].pinned).toBe(true);
  });

  it("counts: only my own lists are counted, whatever ids are sent; at most 20 a minute", async () => {
    as("a");
    const mine = await saveViewAction(input);
    if (!mine.ok) throw new Error("save failed");
    as("b");
    const theirs = await saveViewAction({ ...input, name: "B's" });
    if (!theirs.ok) throw new Error("save failed");
    as("a");
    const r = await viewStatsAction({ ids: [mine.view.id, theirs.view.id, crypto.randomUUID()] });
    expect(r.ok && Object.keys(r.stats)).toEqual([mine.view.id]);
    expect(await viewStatsAction({ ids: ["nope"] })).toMatchObject({ ok: false, signedIn: true });
    let last;
    for (let i = 0; i < WRITE_LIMITS.viewStats + 1; i++) last = await viewStatsAction({ ids: [] });
    expect(last).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
  });

  it("Make a list from these…: a private list of the first titles, owned by me, in the list's order", async () => {
    for (const id of [1, 2, 3]) await db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, homeReleaseDate: `2026-11-0${id}`, firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, originalLanguage: "en", tmdbPopularity: 1 });
    as("a");
    const v = await saveViewAction({ scope: "home", name: "All of them", params: { lang: "all", released: "all" } });
    if (!v.ok) throw new Error("save failed");
    const r = await makeListFromViewAction({ id: v.view.id, userId: "b" });
    expect(r).toMatchObject({ ok: true, count: 3 });
    if (!r.ok) throw new Error("no list");
    const [list] = await db.select().from(lists);
    expect(list).toMatchObject({ slug: r.slug, ownerId: "a", name: "All of them", visibility: "private" });
    const items = await db.select().from(listItems).orderBy(listItems.position);
    expect(items.map((i: { tmdbId: number }) => i.tmdbId)).toEqual([3, 2, 1]);
    // not somebody else's list, and nothing to snapshot is a message, not a list
    as("b");
    expect(await makeListFromViewAction({ id: v.view.id })).toMatchObject({ ok: false, code: "notfound" });
    as("a");
    const none = await saveViewAction({ scope: "home", name: "Nothing", params: { lang: "all", rt: "100", released: "all" } });
    if (!none.ok) throw new Error("save failed");
    expect(await makeListFromViewAction({ id: none.view.id })).toMatchObject({ ok: false, error: expect.stringMatching(/nothing matches/i) });
    expect(await db.select().from(lists)).toHaveLength(1);
  });

  const manyMovies = async (n: number, adult: number[] = []) => {
    for (let id = 1; id <= n; id++) await db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, homeReleaseDate: `2026-10-${String(id).padStart(2, "0")}`, firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, originalLanguage: "en", tmdbPopularity: 1, adult: adult.includes(id) });
  };

  it("Make a list from these…: a batch that fails leaves no half-made list behind", async () => {
    // 30 titles = two batches of 25 and 5; newest first, so movie 3 (an adult title that slipped in) is in the second batch
    await manyMovies(30, [3]);
    as("a");
    const v = await saveViewAction({ scope: "home", name: "Thirty", params: { lang: "all", released: "all" } });
    if (!v.ok) throw new Error("save failed");
    const r = await makeListFromViewAction({ id: v.view.id });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/couldn.t find/i) });
    expect(await db.select().from(lists)).toHaveLength(0);
    expect(await db.select().from(listItems)).toHaveLength(0);
    // and once the title is fine, the same action works (nothing was left half done to collide with)
    await db.update(movies).set({ adult: false });
    expect(await makeListFromViewAction({ id: v.view.id })).toMatchObject({ ok: true, count: 30 });
    expect(await db.select().from(listItems)).toHaveLength(30);
  });

  it("Make a list from these…: at the lists cap it says so and creates nothing", async () => {
    await manyMovies(2);
    as("a");
    for (let i = 0; i < LIST_LIMITS.listsPerUser; i++) await db.insert(lists).values({ slug: `s${i}`, ownerId: "a", name: `L${i}`, shareToken: `t${i}` });
    const v = await saveViewAction({ scope: "home", name: "Two", params: { lang: "all", released: "all" } });
    if (!v.ok) throw new Error("save failed");
    expect(await makeListFromViewAction({ id: v.view.id })).toMatchObject({ ok: false, error: expect.stringMatching(/up to \d+ lists/i) });
    expect(await db.select().from(lists)).toHaveLength(LIST_LIMITS.listsPerUser);
    expect(await db.select().from(listItems)).toHaveLength(0);
  });

  it("the page's 'I looked' call has its own rate limit: editing lists never uses it up, and looking never uses up editing", async () => {
    as("a");
    const r = await saveViewAction(input);
    if (!r.ok) throw new Error("save failed");
    // use up the edit bucket (the save above was the first)
    let last;
    for (let i = 0; i < WRITE_LIMITS.views - 1; i++) last = await pinViewAction({ id: r.view.id, pinned: i % 2 === 0 });
    expect(last).toMatchObject({ ok: true });
    expect(await pinViewAction({ id: r.view.id, pinned: true })).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
    // looking still works
    expect(await markViewSeenAction({ id: r.view.id })).toMatchObject({ ok: true });
    const rows = await db.select().from(writeLimits);
    expect(rows.map((x: { bucket: string }) => x.bucket).sort()).toEqual(["viewSeen", "views"]);
  });
});
