import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { ZodError } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { createView, deleteView, listViews, moveView, renameView, updateViewParams } from "./saved-views";
import { MAX_VIEWS_PER_SCOPE } from "./view-params";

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
    expect(view.params).toEqual({ services: "netflix", released: "2025-", lang: "en", rt: "80", critics: "20", audience: "500", votes: "1000" });
    const [row] = await db.select().from(savedViews);
    expect(row.params).toEqual(view.params); // stored canonical, not as sent
    // Theaters: no services / types, its own sorts
    const t = must(await save("a", "Hot", { services: "netflix", types: "free", sort: "popular" }, "theaters")).view;
    expect(t.params).toEqual({ lang: "en", critics: "20", audience: "500", votes: "1000", sort: "popular" });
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

  it("the database itself refuses a bad scope or an empty / long name", async () => {
    const row = { userId: "a", params: {} };
    await expect(db.insert(savedViews).values({ ...row, scope: "tv", name: "A" })).rejects.toThrow();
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
    expect(r.view.params).toEqual({ imdb: "7", lang: "en", critics: "20", audience: "500", votes: "1000", sort: "popular" });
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
});
