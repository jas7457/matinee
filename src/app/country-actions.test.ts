import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, jar: new Map<string, { value: string; opts: Record<string, unknown> }>(), ip: 1, revalidate: vi.fn() }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": `10.0.0.${h.ip}` }),
  cookies: async () => ({ set: (k: string, value: string, opts: Record<string, unknown>) => void h.jar.set(k, { value, opts }), get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k)!.value } : undefined) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
// Canada is selectable in this test file (it is not in production yet).
vi.mock("@/lib/countries", async (orig) => {
  const m = await orig<typeof import("@/lib/countries")>();
  return { ...m, selectableCountries: () => ["US", "CA"], effectiveCountry: (v: unknown) => { const c = m.parseCountry(v); return c ?? m.DEFAULT_COUNTRY; } };
});

import { loadCountry } from "@/lib/country-load";
import { setCountryAction } from "./country-actions";

const { user, userSettings, writeLimits, userTitles, titleCountry, movies } = schema;

describe("setCountryAction", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-country-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  beforeEach(async () => {
    for (const t of [writeLimits, userSettings, user]) await db.delete(t);
    await db.insert(user).values({ id: "a", name: "A", email: "a@x.example" });
    h.session = null;
    h.jar.clear();
    h.ip += 1; // a fresh per-IP budget for every test
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);

  it("signed out: only the cookie is set (a year, httpOnly, same-site lax)", async () => {
    expect(await setCountryAction("CA")).toEqual({ ok: true, country: "CA" });
    expect(h.jar.get("matinee_country")).toMatchObject({ value: "CA", opts: { path: "/", httpOnly: true, sameSite: "lax", maxAge: 365 * 24 * 3600 } });
    expect(await db.select().from(userSettings)).toHaveLength(0);
  });

  it("signed in: saved on the account (the session says who) and in the cookie; the account wins over a stale cookie", async () => {
    as("a");
    expect(await setCountryAction("ca")).toEqual({ ok: true, country: "CA" });
    expect((await db.select().from(userSettings).where(eq(userSettings.userId, "a")))[0].country).toBe("CA");
    expect(await loadCountry(db, "a", "US")).toBe("CA");
    expect(await setCountryAction("US")).toEqual({ ok: true, country: "US" });
    expect(await loadCountry(db, "a", "CA")).toBe("US");
  });

  it("a person who only chose while signed out: the cookie's country is copied onto the account once (an account's own choice is never overwritten)", async () => {
    await db.insert(userSettings).values({ userId: "a" });
    expect(await loadCountry(db, "a", null)).toBe("US");
    expect((await db.select().from(userSettings).where(eq(userSettings.userId, "a")))[0].country).toBeNull();
    expect(await loadCountry(db, "a", "CA")).toBe("CA");
    expect((await db.select().from(userSettings).where(eq(userSettings.userId, "a")))[0].country).toBe("CA");
    expect(await loadCountry(db, "a", "US")).toBe("CA"); // the account wins now
    expect(await loadCountry(db, "a", "GB")).toBe("CA");
  });

  it("no revalidation of the whole site (the client refreshes the page)", async () => {
    h.revalidate.mockClear();
    as("a");
    await setCountryAction("CA");
    expect(h.revalidate).not.toHaveBeenCalled();
  });

  it("switching country re-judges what the person waits for: already on a service there is no news; not there yet is worth waiting for", async () => {
    await db.insert(userSettings).values({ userId: "a", country: "US" });
    await db.delete(movies);
    for (const id of [1, 2, 3]) await db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}` });
    // 1: streamable in Canada, not in the US. 2: streamable in the US, not in Canada. 3: streamable in both.
    await db.delete(titleCountry);
    await db.insert(titleCountry).values([
      { mediaType: "movie", tmdbId: 1, country: "CA", isAvailable: true },
      { mediaType: "movie", tmdbId: 2, country: "US", isAvailable: true },
      { mediaType: "movie", tmdbId: 3, country: "US", isAvailable: true },
      { mediaType: "movie", tmdbId: 3, country: "CA", isAvailable: true },
    ]);
    await db.delete(userTitles);
    await db.insert(userTitles).values([
      { userId: "a", mediaType: "movie", tmdbId: 1, status: "want_to_watch", availableAtAdd: false },
      { userId: "a", mediaType: "movie", tmdbId: 2, status: "want_to_watch", availableAtAdd: true },
      { userId: "a", mediaType: "movie", tmdbId: 3, status: "want_to_watch", availableAtAdd: true },
      { userId: "a", mediaType: "movie", tmdbId: 1 + 10, status: "want_to_watch", availableAtAdd: false, notifiedAt: new Date() }, // already told: left alone
    ]);
    as("a");
    await setCountryAction("CA");
    const flag = async (id: number) => (await db.select().from(userTitles).where(eq(userTitles.tmdbId, id)))[0].availableAtAdd;
    expect([await flag(1), await flag(2), await flag(3), await flag(11)]).toEqual([true, false, true, false]);
  });

  it("refuses anything that isn't a selectable country, and changes nothing", async () => {
    as("a");
    for (const bad of ["GB", "", "CAN", null, undefined, 3, { country: "CA" }, "__proto__"]) expect(await setCountryAction(bad)).toMatchObject({ ok: false });
    expect(h.jar.size).toBe(0);
    expect(await db.select().from(userSettings)).toHaveLength(0);
  });

  it("is rate limited per IP", async () => {
    let refused = 0;
    for (let i = 0; i < 25; i++) if (!(await setCountryAction("CA")).ok) refused++;
    expect(refused).toBeGreaterThan(0);
  });
});
