import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null } }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

import { getHomeSections, homeSectionsInput, saveHomeSections } from "@/lib/home-sections-prefs";
import { ALL_ON } from "@/lib/home-sections";
import { WRITE_LIMITS } from "@/lib/rate-limit";
import { setHomeSectionsAction } from "./sections-actions";

const { user, userSettings, writeLimits } = schema;

describe("Home sections: storage and server action (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-sections-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  const stored = async (id: string) => {
    const rows = await db.select({ k: userSettings.homeSections }).from(userSettings).where(eq(userSettings.userId, id));
    return rows.length ? rows[0].k : "no row";
  };
  beforeEach(async () => {
    for (const t of [userSettings, writeLimits, user]) await db.delete(t);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    as(null);
  });

  it("no settings row = everything on (existing accounts keep the default)", async () => {
    expect(await getHomeSections(db, "a")).toEqual(ALL_ON);
    expect(await stored("a")).toBe("no row");
  });

  it("signed out: the action refuses and writes nothing", async () => {
    expect(await setHomeSectionsAction({ keys: ["trending"] })).toMatchObject({ ok: false, signedIn: false });
    expect(await db.select().from(userSettings)).toHaveLength(0);
    expect(await db.select().from(writeLimits)).toHaveLength(0);
  });

  it("saves the enabled keys for the session user only; a smuggled userId is dropped", async () => {
    as("a");
    const r = await setHomeSectionsAction({ keys: ["carousel", "trending", "friends"], userId: "b" });
    expect(r).toEqual({ ok: true, keys: ["carousel", "trending", "friends"] });
    expect(await stored("a")).toEqual(["carousel", "trending", "friends"]);
    expect(await stored("b")).toBe("no row");
    expect(await getHomeSections(db, "a")).toEqual({ carousel: true, trending: true, popular: false, because: false, friends: true });
    expect(await getHomeSections(db, "b")).toEqual(ALL_ON);
  });

  it("everything on is stored as NULL (Reset to defaults), and keeps the other settings columns", async () => {
    await db.insert(userSettings).values({ userId: "a", services: ["netflix"], handle: "ann" });
    as("a");
    await setHomeSectionsAction({ keys: [] });
    expect(await stored("a")).toEqual([]);
    expect(await getHomeSections(db, "a")).toMatchObject({ carousel: false, trending: false });
    expect(await setHomeSectionsAction({ keys: ["carousel", "trending", "popular", "because", "friends"] })).toEqual({ ok: true, keys: null });
    expect(await stored("a")).toBeNull();
    const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, "a"));
    expect(row).toMatchObject({ services: ["netflix"], handle: "ann" });
  });

  it("bad input is refused and changes nothing: unknown keys, wrong types, too many", async () => {
    as("a");
    await setHomeSectionsAction({ keys: ["trending"] });
    for (const bad of [{ keys: ["trending", "evil"] }, { keys: "trending" }, { keys: [1] }, {}, null, { keys: Array(50).fill("trending") }]) {
      expect(await setHomeSectionsAction(bad)).toMatchObject({ ok: false, signedIn: true });
    }
    expect(await stored("a")).toEqual(["trending"]);
    expect(homeSectionsInput.safeParse({ keys: ["carousel", "trending", "carousel"] }).success).toBe(true);
    await expect(saveHomeSections(db, "a", { keys: ["x"] })).rejects.toThrow();
  });

  it("duplicates and order don't matter: stored canonically", async () => {
    as("a");
    await setHomeSectionsAction({ keys: ["friends", "trending", "friends", "carousel"] });
    expect(await stored("a")).toEqual(["carousel", "trending", "friends"]);
  });

  it("rate limited with the settings bucket (20 / minute), as a result object", async () => {
    as("a");
    for (let i = 0; i < WRITE_LIMITS.settings; i++) expect(await setHomeSectionsAction({ keys: ["trending"] })).toMatchObject({ ok: true });
    expect(await setHomeSectionsAction({ keys: ["trending"] })).toMatchObject({ ok: false, signedIn: true });
  });

  it("deleting the account removes the choice (cascade)", async () => {
    as("a");
    await setHomeSectionsAction({ keys: ["trending"] });
    await db.delete(user).where(eq(user.id, "a"));
    expect(await db.select().from(userSettings)).toHaveLength(0);
  });
});
