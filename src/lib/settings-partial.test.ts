import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { getPrivacy, saveSettings } from "./profile";

const { user, userSettings } = schema;

/** Each Settings page saves only its own fields: whatever it leaves out must stay exactly as it was. */
describe("Settings: partial saves (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-partial-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
    const now = new Date();
    await db.insert(user).values({ id: "u", name: "Ada", email: "u@x.test", emailVerified: true, createdAt: now, updatedAt: now });
  });
  const row = async () => (await db.select().from(userSettings).where(eq(userSettings.userId, "u")))[0];

  it("Browsing saves services, languages, released and minimums without touching privacy, name or handle", async () => {
    expect(await saveSettings(db, "u", { shelvesVisibility: "private", friendsVisibility: "public", defaultReviewVisibility: "private", handle: "ada_l", name: "Ada L" })).toEqual({ ok: true });
    expect(await saveSettings(db, "u", { services: ["netflix", "hulu"], languages: ["en", "fr"], released: "last-5", minCritics: 10, minAudience: 100, minVotes: 500 })).toEqual({ ok: true });
    const r = await row();
    expect(r).toMatchObject({ services: ["netflix", "hulu"], languages: ["en", "fr"], released: "last-5", minCritics: 10, minAudience: 100, minVotes: 500, handle: "ada_l", shelvesVisibility: "private", friendsVisibility: "public", defaultReviewVisibility: "private" });
    const [u] = await db.select().from(user).where(eq(user.id, "u"));
    expect(u.name).toBe("Ada L");
  });

  it("Privacy saves its three fields and leaves the browsing defaults alone", async () => {
    expect(await saveSettings(db, "u", { shelvesVisibility: "public", friendsVisibility: "friends", defaultReviewVisibility: "friends" })).toEqual({ ok: true });
    expect(await getPrivacy(db, "u")).toEqual({ shelvesVisibility: "public", friendsVisibility: "friends", defaultReviewVisibility: "friends" });
    expect(await row()).toMatchObject({ services: ["netflix", "hulu"], languages: ["en", "fr"], released: "last-5", minCritics: 10, minAudience: 100, minVotes: 500 });
  });

  it("Account saves name and username only", async () => {
    expect(await saveSettings(db, "u", { name: "  Ada  Lovelace ", handle: "ada_love" })).toEqual({ ok: true });
    const r = await row();
    expect(r).toMatchObject({ handle: "ada_love", services: ["netflix", "hulu"], minCritics: 10, shelvesVisibility: "public" });
    const [u] = await db.select().from(user).where(eq(user.id, "u"));
    expect(u.name).toBe("Ada Lovelace");
  });

  it("a page's own fields are still validated, and a bad one saves nothing", async () => {
    expect((await saveSettings(db, "u", { minCritics: -1 })).ok).toBe(false);
    expect((await saveSettings(db, "u", { services: ["net flix; drop table"] })).ok).toBe(false);
    expect((await saveSettings(db, "u", { shelvesVisibility: "everybody" })).ok).toBe(false);
    expect(await row()).toMatchObject({ minCritics: 10, services: ["netflix", "hulu"] });
  });

  it("an empty list is a real choice (no services / any language), not 'omitted'", async () => {
    expect(await saveSettings(db, "u", { services: [], languages: [] })).toEqual({ ok: true });
    expect(await row()).toMatchObject({ services: [], languages: [], minCritics: 10 });
  });
});
