import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { ZodError } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import * as schema from "../db/schema";
import { createView, deleteView, getView, listViews, markSeen, moveView, renameView, setPinned, updateViewParams } from "./saved-views";
import { DEFAULT_THRESHOLDS } from "./movie-filters";
import { MAX_VIEWS_PER_SCOPE } from "./view-params";
// The built-in review-count minimums, as the URL / saved-list params carry them.
const MIN = { critics: String(DEFAULT_THRESHOLDS.minCritics), audience: String(DEFAULT_THRESHOLDS.minAudience), votes: String(DEFAULT_THRESHOLDS.minVotes) };

const { user, savedViews } = schema;

describe("saved views (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-views-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });
  beforeEach(async () => {
    await db.delete(user); // cascades saved_views
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
  });
  const save = (u: string, name: string, params: Record<string, string> = { rt: "80" }, scope = "home", extra: object = {}) => createView(db, u, { scope, name, params, ...extra });
  const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
    expect(r.ok).toBe(true);
    return r as Extract<T, { ok: true }>;
  };

  it("saves canonical params: unknown keys dropped, keys the scope doesn't have dropped, name cleaned", async () => {
    const { view } = must(await save("a", "  Netflix \u202E 80%+  ", { services: "netflix", rt: "80", evil: "1", "__proto__": "x", sort: "popular" }));
    expect(view.name).toBe("Netflix 80%+");
    expect(view.params).toEqual({ services: "netflix", released: "all", lang: "en", rt: "80", ...MIN });
    const [row] = await db.select().from(savedViews);
    expect(row.params).toEqual(view.params); // stored canonical, not as sent
    // Theaters: no services / types, its own sorts
    const t = must(await save("a", "Hot", { services: "netflix", types: "free", sort: "popular" }, "theaters")).view;
    expect(t.params).toEqual({ lang: "en", ...MIN, sort: "popular" });
  });

  it("rejects bad input with a ZodError and stores nothing", async () => {
    for (const bad of [
      { scope: "movies", name: "A", params: {} },
      { scope: "home", name: "   ", params: {} },
      { scope: "home", name: "x".repeat(41), params: {} },
      { scope: "home", name: "A", params: { rt: 80 } },
      { scope: "home", name: "A", params: null },
      null,
      "nope",
    ]) await expect(createView(db, "a", bad)).rejects.toBeInstanceOf(ZodError);
    expect(await db.select().from(savedViews)).toHaveLength(0);
  });

  it("the database itself refuses a bad scope, a bad visibility or an empty / long name", async () => {
    const row = { userId: "a", params: {} };
    await expect(db.insert(savedViews).values({ ...row, scope: "movies", name: "A" })).rejects.toThrow();
    await expect(db.insert(savedViews).values({ ...row, scope: "tv", name: "A" })).resolves.toBeDefined();
    await expect(db.insert(savedViews).values({ ...row, scope: "tv", name: "B", visibility: "everyone" })).rejects.toThrow();
    await expect(db.insert(savedViews).values({ ...row, scope: "home", name: "" })).rejects.toThrow();
    await expect(db.insert(savedViews).values({ ...row, scope: "home", name: "x".repeat(41) })).rejects.toThrow();
  });

  it("names are unique per user and page, case-insensitively; replace overwrites; other users and pages are free", async () => {
    must(await save("a", "Top rated"));
    const dup = await save("a", "top RATED", { rt: "90" });
    expect(dup).toMatchObject({ ok: false, code: "duplicate", existing: { name: "Top rated" } });
    must(await save("b", "Top rated")); // another user
    must(await save("a", "Top rated", { rt: "90" }, "theaters")); // another page
    const r = must(await save("a", "top rated", { rt: "90" }, "home", { replace: true }));
    expect(r.view.name).toBe("top rated");
    expect(r.view.params.rt).toBe("90");
    expect(await listViews(db, "a", "home")).toHaveLength(1);
  });

  it("at most 20 views per user and page; replacing at the limit is fine; other pages / users unaffected", async () => {
    for (let i = 0; i < MAX_VIEWS_PER_SCOPE; i++) must(await save("a", `View ${i}`));
    expect(await save("a", "One too many")).toMatchObject({ ok: false, code: "limit" });
    expect(await listViews(db, "a", "home")).toHaveLength(MAX_VIEWS_PER_SCOPE);
    must(await save("a", "view 3", { rt: "55" }, "home", { replace: true }));
    must(await save("a", "One too many", {}, "theaters"));
    must(await save("b", "One too many"));
  });

  it("concurrent saves can't get past the limit", async () => {
    for (let i = 0; i < MAX_VIEWS_PER_SCOPE - 2; i++) must(await save("a", `View ${i}`));
    const rs = await Promise.all([save("a", "x1"), save("a", "x2"), save("a", "x3"), save("a", "x4")]);
    expect(rs.filter((r) => r.ok)).toHaveLength(2);
    expect(await listViews(db, "a", "home")).toHaveLength(MAX_VIEWS_PER_SCOPE);
  });

  it("listing is per user and ordered by position; each new view goes last", async () => {
    must(await save("a", "One"));
    must(await save("a", "Two"));
    must(await save("b", "Other"));
    must(await save("a", "Three", {}, "theaters"));
    expect((await listViews(db, "a", "home")).map((v) => v.name)).toEqual(["One", "Two"]);
    expect((await listViews(db, "a")).map((v) => v.name)).toEqual(["One", "Two", "Three"]);
    expect((await listViews(db, "b")).map((v) => v.name)).toEqual(["Other"]);
  });

  it("rename: cleaned, unique, capitalization of its own name is allowed", async () => {
    const one = must(await save("a", "One")).view;
    must(await save("a", "Two"));
    expect(must(await renameView(db, "a", { id: one.id, name: "  ONE " })).view.name).toBe("ONE");
    expect(await renameView(db, "a", { id: one.id, name: "two" })).toMatchObject({ ok: false, code: "duplicate" });
    await expect(renameView(db, "a", { id: one.id, name: "" })).rejects.toBeInstanceOf(ZodError);
    await expect(renameView(db, "a", { id: "not-a-uuid", name: "X" })).rejects.toBeInstanceOf(ZodError);
  });

  it("update to current filters replaces the params, canonicalized for the view's own page", async () => {
    const v = must(await save("a", "Hot", { rt: "70" }, "theaters")).view;
    const r = must(await updateViewParams(db, "a", { id: v.id, params: { services: "netflix", imdb: "7", sort: "popular", junk: "1" } }));
    expect(r.view.params).toEqual({ imdb: "7", lang: "en", ...MIN, sort: "popular" });
  });

  it("one user can't read, rename, update, move or delete another user's view", async () => {
    const mine = must(await save("a", "Mine")).view;
    const gone = { ok: false, code: "notfound" };
    expect(await renameView(db, "b", { id: mine.id, name: "Stolen" })).toMatchObject(gone);
    expect(await updateViewParams(db, "b", { id: mine.id, params: { rt: "1" } })).toMatchObject(gone);
    expect(await moveView(db, "b", { id: mine.id, direction: "up" })).toMatchObject(gone);
    expect(await deleteView(db, "b", { id: mine.id })).toMatchObject(gone);
    expect(await listViews(db, "b")).toEqual([]);
    const [row] = await db.select().from(savedViews).where(eq(savedViews.id, mine.id));
    expect(row).toMatchObject({ userId: "a", name: "Mine" });
    expect(row.params.rt).toBe("80");
    expect(must(await deleteView(db, "a", { id: mine.id }))).toBeTruthy();
    expect(await listViews(db, "a")).toEqual([]);
  });

  it("move swaps neighbours within one page only; the ends stay put", async () => {
    const a = must(await save("a", "A")).view;
    const b = must(await save("a", "B")).view;
    const c = must(await save("a", "C")).view;
    must(await save("a", "T", {}, "theaters"));
    const names = (r: { views: { name: string }[] }) => r.views.map((v) => v.name);
    expect(names(must(await moveView(db, "a", { id: c.id, direction: "up" })))).toEqual(["A", "C", "B"]);
    expect(names(must(await moveView(db, "a", { id: a.id, direction: "up" })))).toEqual(["A", "C", "B"]);
    expect(names(must(await moveView(db, "a", { id: a.id, direction: "down" })))).toEqual(["C", "A", "B"]);
    expect(names(must(await moveView(db, "a", { id: b.id, direction: "down" })))).toEqual(["C", "A", "B"]);
    expect((await listViews(db, "a", "theaters")).map((v) => v.name)).toEqual(["T"]);
  });

  it("deleting the account deletes the views", async () => {
    must(await save("a", "One"));
    await db.delete(user).where(eq(user.id, "a"));
    expect(await db.select().from(savedViews)).toHaveLength(0);
  });

  it("TV smart lists: saved with the TV keys, listed on their own page, counted in the per-page limit", async () => {
    const v = must(await save("a", "Drama", { genres: "18", status: "returning", rt: "85", services: "mine" }, "tv")).view;
    expect(v.scope).toBe("tv");
    expect(v.params).toEqual({ services: "mine", released: "all", status: "returning", genres: "18", lang: "en", rt: "85", ...MIN });
    expect((await listViews(db, "a", "tv")).map((x) => x.name)).toEqual(["Drama"]);
    expect(await listViews(db, "a", "home")).toEqual([]);
    // the same name is free on another page
    must(await save("a", "Drama", {}, "home"));
  });

  it("new columns: unpinned, private, seen_at set", async () => {
    const t = new Date("2026-11-20T15:00:00Z");
    const v = must(await createView(db, "a", { scope: "home", name: "One", params: {} }, t)).view;
    expect(v.pinned).toBe(false);
    const [row] = await db.select().from(savedViews).where(eq(savedViews.id, v.id));
    expect(row.visibility).toBe("private");
    expect(new Date(row.seenAt).getTime()).toBeGreaterThan(0);
  });

  it("getView: the owner's list by id; a foreign, deleted or malformed id are all null", async () => {
    const v = must(await save("a", "Mine")).view;
    expect(await getView(db, "a", v.id)).toMatchObject({ id: v.id, name: "Mine" });
    expect(await getView(db, "b", v.id)).toBeNull();
    expect(await getView(db, "a", crypto.randomUUID())).toBeNull();
    for (const bad of ["x", "1; drop table saved_views", "", null, undefined, 5, {}]) expect(await getView(db, "a", bad)).toBeNull();
    await deleteView(db, "a", { id: v.id });
    expect(await getView(db, "a", v.id)).toBeNull();
  });

  it("pin: up to 3 per page, unpin frees a slot, other pages and users are separate, pinning twice is fine", async () => {
    const ids: string[] = [];
    for (const n of ["A", "B", "C", "D"]) ids.push(must(await save("a", n)).view.id);
    for (const id of ids.slice(0, 3)) expect(must(await setPinned(db, "a", { id, pinned: true })).view.pinned).toBe(true);
    expect(await setPinned(db, "a", { id: ids[3], pinned: true })).toMatchObject({ ok: false, code: "limit", error: expect.stringMatching(/up to 3/) });
    expect(must(await setPinned(db, "a", { id: ids[0], pinned: true })).view.pinned).toBe(true); // already pinned: no limit error
    expect(must(await setPinned(db, "a", { id: ids[0], pinned: false })).view.pinned).toBe(false);
    expect(must(await setPinned(db, "a", { id: ids[3], pinned: true })).view.pinned).toBe(true);
    // another page and another user have their own 3
    const t = must(await save("a", "T", {}, "theaters")).view.id;
    expect(must(await setPinned(db, "a", { id: t, pinned: true })).view.pinned).toBe(true);
    const other = must(await save("b", "A")).view.id;
    expect(must(await setPinned(db, "b", { id: other, pinned: true })).view.pinned).toBe(true);
    // nobody pins somebody else's list
    expect(await setPinned(db, "b", { id: ids[1], pinned: false })).toMatchObject({ ok: false, code: "notfound" });
    expect((await getView(db, "a", ids[1]))?.pinned).toBe(true);
  });

  it("concurrent pins can't exceed 3", async () => {
    const ids: string[] = [];
    for (const n of ["A", "B", "C", "D", "E"]) ids.push(must(await save("a", n)).view.id);
    await Promise.all(ids.map((id) => setPinned(db, "a", { id, pinned: true })));
    expect((await listViews(db, "a")).filter((v) => v.pinned)).toHaveLength(3);
  });

  it("pinning the same list twice at once is fine, and the cap counts the other lists (the row is re-read under the lock)", async () => {
    const ids: string[] = [];
    for (const n of ["A", "B", "C"]) ids.push(must(await save("a", n)).view.id);
    await setPinned(db, "a", { id: ids[0], pinned: true });
    await setPinned(db, "a", { id: ids[1], pinned: true });
    // two taps on the third list's pin: both succeed (it used to refuse the second one: the pre-lock read said "not pinned")
    const both = await Promise.all([setPinned(db, "a", { id: ids[2], pinned: true }), setPinned(db, "a", { id: ids[2], pinned: true })]);
    expect(both.map((r) => r.ok)).toEqual([true, true]);
    expect((await listViews(db, "a")).filter((v) => v.pinned)).toHaveLength(3);
    // a pin racing an unpin of the same list ends in one consistent state, never over the cap
    const d = must(await save("a", "D")).view.id;
    await Promise.all([setPinned(db, "a", { id: ids[0], pinned: false }), setPinned(db, "a", { id: d, pinned: true }), setPinned(db, "a", { id: ids[2], pinned: true })]);
    expect((await listViews(db, "a")).filter((v) => v.pinned).length).toBeLessThanOrEqual(3);
  });

  it("replacing a list with the same name starts its 'new' over (seen_at = now)", async () => {
    const t0 = new Date("2026-11-01T12:00:00Z");
    const v = must(await createView(db, "a", { scope: "home", name: "Same", params: { rt: "80" } }, t0)).view;
    expect(v.seenAt).toBe(t0.toISOString());
    const t1 = new Date("2026-11-20T12:00:00Z");
    const r = must(await createView(db, "a", { scope: "home", name: "same", params: { rt: "60" }, replace: true }, t1)).view;
    expect(r.id).toBe(v.id);
    expect(r.seenAt).toBe(t1.toISOString());
  });

  it("migration 0031: lists that existed before it start unpinned, private and 'seen' at the migration (their 'new' counts from then)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "drizzle-before-"));
    cpSync("./drizzle", dir, { recursive: true });
    const journalPath = join(dir, "meta/_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
    const at = journal.entries.findIndex((e) => e.tag.startsWith("0031_"));
    expect(at).toBeGreaterThan(0);
    const all = journal.entries;
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: all.slice(0, at) }));
    const old = drizzle(mkdtempSync(join(tmpdir(), "pg-views-old-")), { schema });
    await migrate(old, { migrationsFolder: dir });
    await old.execute(sql`insert into "user" (id, name, email, email_verified) values ('o', 'o', 'o@example.com', false)`);
    await old.execute(sql`insert into saved_views (user_id, scope, name, params) values ('o', 'home', 'Old list', '{"rt":"80"}'::jsonb)`);
    const before = Date.now();
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: all }));
    await migrate(old, { migrationsFolder: dir });
    const [row] = await old.select().from(savedViews);
    expect(row).toMatchObject({ name: "Old list", pinned: false, visibility: "private" });
    expect(row.seenAt.getTime()).toBeGreaterThanOrEqual(before - 5000);
    expect(row.seenAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("markSeen: sets the time, owner only", async () => {
    const t0 = new Date("2026-11-01T12:00:00Z");
    const v = must(await createView(db, "a", { scope: "home", name: "One", params: {} }, t0)).view;
    const later = new Date("2026-11-20T12:00:00Z");
    const seen = must(await markSeen(db, "a", { id: v.id }, later)).view;
    expect(seen.seenAt).toBe(later.toISOString());
    expect(await markSeen(db, "b", { id: v.id }, new Date())).toMatchObject({ ok: false, code: "notfound" });
    expect((await getView(db, "a", v.id))?.seenAt).toBe(later.toISOString());
  });

  it("renaming, updating and pinning leave seen_at alone; updating the filters keeps pinned", async () => {
    const t = new Date("2026-11-10T10:00:00Z");
    const v = must(await createView(db, "a", { scope: "home", name: "One", params: {} }, t)).view;
    must(await setPinned(db, "a", { id: v.id, pinned: true }));
    const [before] = await db.select().from(savedViews).where(eq(savedViews.id, v.id));
    must(await renameView(db, "a", { id: v.id, name: "Two" }));
    must(await updateViewParams(db, "a", { id: v.id, params: { rt: "70" } }));
    const [after] = await db.select().from(savedViews).where(eq(savedViews.id, v.id));
    expect(after.seenAt.getTime()).toBe(before.seenAt.getTime());
    expect(after).toMatchObject({ name: "Two", pinned: true });
  });
});
