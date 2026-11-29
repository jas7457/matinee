import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

// The browser sent a cookie that turns everything off.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "matinee_sections" ? { value: "-" } : undefined) }) }));

import { ALL_ON } from "./home-sections";
import { loadSectionPrefs } from "./home-sections-prefs";

describe("loadSectionPrefs", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-secprefs-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db.insert(schema.user).values({ id: "a", name: "A", email: "a@x.example" });
  });

  it("signed in: the account is the authority, the cookie is ignored", async () => {
    expect(await loadSectionPrefs(db, "a")).toEqual(ALL_ON);
    await db.insert(schema.userSettings).values({ userId: "a", homeSections: ["carousel", "trending"] });
    expect(await loadSectionPrefs(db, "a")).toEqual({ carousel: true, trending: true, popular: false, because: false, friends: false });
  });

  it("signed out: the cookie decides", async () => {
    expect(await loadSectionPrefs(db, null)).toEqual({ carousel: false, trending: false, popular: false, because: false, friends: false });
  });

  it("a database failure falls back to everything on (signed in), never to the cookie", async () => {
    const broken = { select: () => { throw new Error("db down"); } };
    expect(await loadSectionPrefs(broken as never, "a")).toEqual(ALL_ON);
  });
});
