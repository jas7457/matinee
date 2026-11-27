import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { linkUrl } from "./ios-safari";
import {
  approveLink,
  cancelLink,
  claimLink,
  CODE_ALPHABET,
  CODE_LENGTH,
  formatCode,
  generateCode,
  generateSecret,
  hashSecret,
  isSecretShape,
  LINK_MAX_STARTS_PER_HOUR,
  LINK_MAX_STARTS_PER_MINUTE,
  LINK_MIN_POLL_GAP_MS,
  LINK_TTL_MS,
  LinkRateError,
  lookupLink,
  normalizeCode,
  startLink,
} from "./app-link";

const { appLinkCodes, user } = schema;

describe("codes and secrets (pure)", () => {
  it("codes are 8 characters from the unambiguous alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const c = generateCode();
      expect(c).toHaveLength(CODE_LENGTH);
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OILU]/);
  });
  it("formats and normalizes: case, spaces and dashes don't matter; anything else is refused", () => {
    expect(formatCode("ABCDEFGH")).toBe("ABCD-EFGH");
    expect(normalizeCode("abcd-efgh")).toBe("ABCDEFGH");
    expect(normalizeCode(" ab cd  efgh ")).toBe("ABCDEFGH");
    expect(normalizeCode("ABCD-EFG")).toBeNull(); // too short
    expect(normalizeCode("ABCD-EFGHJ")).toBeNull(); // too long
    expect(normalizeCode("ABCD-EF0H")).toBeNull(); // 0 isn't in the alphabet
    expect(normalizeCode("ABCD-EF<>")).toBeNull();
    expect(normalizeCode("x".repeat(500))).toBeNull();
    expect(normalizeCode(undefined)).toBeNull();
    expect(normalizeCode(12345678)).toBeNull();
  });
  it("secrets are 256-bit base64url, unique, and checked for shape before use", () => {
    const a = generateSecret();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateSecret()).not.toBe(a);
    expect(isSecretShape(a)).toBe(true);
    for (const bad of ["", "short", `${a}x`, `${a.slice(0, 42)}!`, null, undefined, 42, { a }]) expect(isSecretShape(bad)).toBe(false);
    expect(hashSecret(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSecret(a)).not.toContain(a);
  });
});

describe("app link lifecycle (PGlite)", () => {
  let db: ReturnType<typeof drizzle<typeof schema>>;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-app-link-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
    for (const id of ["u1", "u2"]) await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com`, emailVerified: true }).onConflictDoNothing();
  });
  beforeEach(async () => {
    await db.delete(appLinkCodes);
  });
  const T0 = new Date("2026-03-01T12:00:00Z");
  const at = (ms: number) => new Date(T0.getTime() + ms);
  const start = (ip = "1.1.1.1", now = T0) => startLink(db, { ip, device: "iPhone", now });

  it("start: stores only the HASH of the secret and the IP, a ~10 minute expiry, and the device label", async () => {
    const s = await start();
    expect(s.expiresAt.getTime() - T0.getTime()).toBe(LINK_TTL_MS);
    const [row] = await db.select().from(appLinkCodes);
    expect(row.code).toBe(s.code);
    expect(row.secretHash).toBe(hashSecret(s.secret));
    expect(JSON.stringify(row)).not.toContain(s.secret);
    expect(JSON.stringify(row)).not.toContain("1.1.1.1");
    expect(row.status).toBe("pending");
    expect(row.device).toBe("iPhone");
    expect(row.userId).toBeNull();
  });

  it("happy path: start → lookup (read only) → approve → claim returns the approver once", async () => {
    const s = await start();
    expect(await lookupLink(db, formatCode(s.code), at(1000))).toEqual({ device: "iPhone" });
    expect((await db.select().from(appLinkCodes))[0].status).toBe("pending"); // lookup changes nothing
    expect(await claimLink(db, s.secret, at(2000))).toEqual({ status: "pending" });
    expect(await approveLink(db, "u1", s.code.toLowerCase(), at(3000))).toBe(true);
    expect(await claimLink(db, s.secret, at(4000))).toEqual({ status: "approved", userId: "u1" });
    // single use: the same secret never yields a session again
    expect(await claimLink(db, s.secret, at(5000))).toEqual({ status: "gone" });
    expect((await db.select().from(appLinkCodes))[0].status).toBe("consumed");
  });

  it("prefilled /link?code=…: the URL the app opens in Safari carries a code that looks up, approves once, expires, and is useless without the secret", async () => {
    const s = await start();
    const fromUrl = (u: string) => normalizeCode(new URL(u).searchParams.get("code"));
    const url = linkUrl("https://matinee-topaz.vercel.app", formatCode(s.code));
    expect(url).toBe(`https://matinee-topaz.vercel.app/link?code=${formatCode(s.code)}`);
    expect(url).not.toContain(s.secret); // the secret never goes into a URL
    expect(fromUrl(url)).toBe(s.code);
    expect(await lookupLink(db, fromUrl(url), at(1000))).toEqual({ device: "iPhone" });
    expect(await claimLink(db, s.code, at(1500))).toEqual({ status: "gone" }); // the code from the URL can't claim a session
    expect(await approveLink(db, "u1", fromUrl(url), at(2000))).toBe(true);
    expect(await approveLink(db, "u2", fromUrl(url), at(2001))).toBe(false); // single use
    // junk in the query string is rejected before the database is touched
    for (const bad of ["", "ABCD", "ABCD-EFG!", "../../etc", "ABCD-EFGH-IJKL"]) expect(normalizeCode(bad)).toBeNull();
    // expiry
    const t = await start("9.9.9.9");
    expect(await lookupLink(db, fromUrl(linkUrl("https://x.test", formatCode(t.code))), at(LINK_TTL_MS + 1))).toBeNull();
  });

  it("a code can be approved once; a used code can't be looked up or approved again", async () => {
    const s = await start();
    expect(await approveLink(db, "u1", s.code, at(1000))).toBe(true);
    expect(await approveLink(db, "u2", s.code, at(1001))).toBe(false); // second approver loses: the app can't end up as someone else
    expect(await lookupLink(db, s.code, at(1002))).toBeNull();
    expect(await claimLink(db, s.secret, at(2000))).toEqual({ status: "approved", userId: "u1" });
  });

  it("two simultaneous claims: exactly one gets the session", async () => {
    const s = await start();
    await approveLink(db, "u1", s.code, at(1000));
    const [a, b] = await Promise.all([claimLink(db, s.secret, at(2000)), claimLink(db, s.secret, at(2000))]);
    expect([a.status, b.status].sort()).toEqual(["approved", "gone"]);
  });

  it("binding: the code alone is worthless; only the starting app's secret claims, and other secrets learn nothing", async () => {
    const s = await start();
    await approveLink(db, "u1", s.code, at(1000));
    expect(await claimLink(db, generateSecret(), at(2000))).toEqual({ status: "gone" }); // someone who knows the code but not the secret
    expect(await claimLink(db, s.code, at(2000))).toEqual({ status: "gone" }); // the code is not a secret
    expect(await claimLink(db, undefined, at(2000))).toEqual({ status: "gone" });
    expect(await claimLink(db, "'; drop table app_link_codes; --", at(2000))).toEqual({ status: "gone" });
    expect(await claimLink(db, s.secret, at(3000))).toEqual({ status: "approved", userId: "u1" });
  });

  it("two apps at once don't mix up: each secret gets its own approver", async () => {
    const a = await start("1.1.1.1");
    const b = await start("2.2.2.2");
    await approveLink(db, "u1", a.code, at(1000));
    await approveLink(db, "u2", b.code, at(1000));
    expect(await claimLink(db, b.secret, at(2000))).toEqual({ status: "approved", userId: "u2" });
    expect(await claimLink(db, a.secret, at(2000))).toEqual({ status: "approved", userId: "u1" });
  });

  it("expiry: an expired code can't be looked up or approved, and an expired approval can't be claimed", async () => {
    const s = await start();
    const late = at(LINK_TTL_MS + 1);
    expect(await lookupLink(db, s.code, late)).toBeNull();
    expect(await approveLink(db, "u1", s.code, late)).toBe(false);
    expect(await claimLink(db, s.secret, late)).toEqual({ status: "expired" });
    expect(await db.select().from(appLinkCodes)).toHaveLength(0); // and the row is gone

    const s2 = await start("3.3.3.3", at(0));
    await approveLink(db, "u1", s2.code, at(1000));
    expect(await claimLink(db, s2.secret, at(LINK_TTL_MS + 5))).toEqual({ status: "expired" }); // approved but never collected in time
  });

  it("bad input never approves", async () => {
    const s = await start();
    for (const bad of ["", "ABCD", "ABCD-EF0H", undefined, null, 5, "ABCD-EFGH-IJKL"]) expect(await approveLink(db, "u1", bad, at(1000))).toBe(false);
    expect(await approveLink(db, "u1", s.code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA", at(1000))).toBe(false); // a well-formed but unknown code
    expect((await db.select().from(appLinkCodes))[0].status).toBe("pending");
  });

  it("polling is throttled to one check per second per link, but collecting an approval never is", async () => {
    const s = await start();
    expect(await claimLink(db, s.secret, at(1000))).toEqual({ status: "pending" });
    expect(await claimLink(db, s.secret, at(1000 + LINK_MIN_POLL_GAP_MS - 1))).toEqual({ status: "slow" });
    expect(await claimLink(db, s.secret, at(1000 + LINK_MIN_POLL_GAP_MS + 1))).toEqual({ status: "pending" });
    await approveLink(db, "u1", s.code, at(3000));
    expect(await claimLink(db, s.secret, at(3001))).toEqual({ status: "approved", userId: "u1" });
  });

  it("starts are rate limited per IP (per minute and per hour); other IPs and later windows are unaffected", async () => {
    for (let i = 0; i < LINK_MAX_STARTS_PER_MINUTE; i++) await start("9.9.9.9", at(i * 100));
    await expect(start("9.9.9.9", at(1000))).rejects.toBeInstanceOf(LinkRateError);
    await expect(start("8.8.8.8", at(1000))).resolves.toBeTruthy();
    // a minute later the per-minute window has cleared…
    for (let i = 0; i < LINK_MAX_STARTS_PER_HOUR - LINK_MAX_STARTS_PER_MINUTE; i++) await start("9.9.9.9", at(61_000 + i * 20_000));
    // …but the hourly cap still holds
    await expect(start("9.9.9.9", at(3_000_000))).rejects.toBeInstanceOf(LinkRateError);
    // an hour on, it clears
    await expect(start("9.9.9.9", at(3_700_000))).resolves.toBeTruthy();
  });

  it("start sweeps rows that expired more than an hour ago", async () => {
    await start("1.1.1.1", at(0));
    await start("2.2.2.2", at(2 * 3_600_000));
    expect(await db.select().from(appLinkCodes)).toHaveLength(1);
  });

  it("cancel drops the link so its code stops working; a wrong secret cancels nothing", async () => {
    const s = await start();
    await cancelLink(db, generateSecret());
    await cancelLink(db, undefined);
    expect(await db.select().from(appLinkCodes)).toHaveLength(1);
    await cancelLink(db, s.secret);
    expect(await lookupLink(db, s.code, at(1000))).toBeNull();
    expect(await approveLink(db, "u1", s.code, at(1000))).toBe(false);
  });

  it("deleting the user removes their approved links", async () => {
    await db.insert(user).values({ id: "tmp", name: "Tmp", email: "tmp@example.com", emailVerified: true });
    const s = await start();
    await approveLink(db, "tmp", s.code, at(1000));
    await db.delete(user).where(eq(user.id, "tmp"));
    expect(await db.select().from(appLinkCodes)).toHaveLength(0);
  });

  it("the database refuses an approved row without a user", async () => {
    const s = await start();
    await expect(db.update(appLinkCodes).set({ status: "approved" }).where(eq(appLinkCodes.secretHash, hashSecret(s.secret)))).rejects.toThrow();
  });
});
