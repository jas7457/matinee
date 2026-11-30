import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, jar: new Map<string, { value: string; opts: Record<string, unknown> }>(), ip: 1 }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": `10.0.0.${h.ip}` }),
  cookies: async () => ({ set: (k: string, value: string, opts: Record<string, unknown>) => void h.jar.set(k, { value, opts }), get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k)!.value } : undefined) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Canada is selectable in this test file (it is not in production yet).
vi.mock("@/lib/countries", async (orig) => {
  const m = await orig<typeof import("@/lib/countries")>();
  return { ...m, selectableCountries: () => ["US", "CA"], effectiveCountry: (v: unknown) => { const c = m.parseCountry(v); return c ?? m.DEFAULT_COUNTRY; } };
});

import { loadCountry } from "@/lib/country-load";
import { setCountryAction } from "./country-actions";

const { user, userSettings, writeLimits } = schema;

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

  it("until a signed-in user chooses, the cookie's choice stands", async () => {
    await db.insert(userSettings).values({ userId: "a" });
    expect(await loadCountry(db, "a", "CA")).toBe("CA");
    expect(await loadCountry(db, "a", null)).toBe("US");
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
