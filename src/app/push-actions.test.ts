import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1" }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": h.ua }) }));

import { saveSubscription } from "@/lib/push-subscriptions";
import { removePushDeviceAction, sendTestPushAction, setPushPrefAction, subscribePushAction, unsubscribePushAction } from "./push-actions";

const { user, userSettings, pushSubscriptions, notificationPrefs, writeLimits } = schema;
const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
const sub = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys });

describe("push server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-push-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  const endpoints = async (u: string) => (await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, u))).map((r: { endpoint: string }) => r.endpoint.split("/").pop());
  beforeEach(async () => {
    for (const t of [pushSubscriptions, notificationPrefs, writeLimits, userSettings, user]) await db.delete(t);
    for (const id of ["a", "b"]) {
      await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@x.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    as(null);
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  it("signed out: every action refuses and changes nothing", async () => {
    const refused = { ok: false, signedIn: false };
    expect(await subscribePushAction(sub("x"))).toMatchObject(refused);
    expect(await unsubscribePushAction({ endpoint: sub("x").endpoint })).toMatchObject(refused);
    expect(await removePushDeviceAction({ id: "11111111-1111-4111-8111-111111111111" })).toMatchObject(refused);
    expect(await sendTestPushAction()).toMatchObject(refused);
    expect(await setPushPrefAction({ type: "friend_review", enabled: false })).toMatchObject(refused);
    expect(await db.select().from(pushSubscriptions)).toHaveLength(0);
    expect(await db.select().from(notificationPrefs)).toHaveLength(0);
  });

  it("subscribe: the device belongs to the session user (a smuggled userId is dropped), labelled from the User-Agent, no endpoint comes back", async () => {
    as("a");
    const r = await subscribePushAction({ ...sub("one"), userId: "b" });
    expect(r).toMatchObject({ ok: true, device: { label: "iPhone · Safari", failing: false } });
    expect(JSON.stringify(r)).not.toContain("fcm.googleapis.com");
    expect(JSON.stringify(r)).not.toContain(keys.auth);
    expect(await endpoints("a")).toEqual(["one"]);
    expect(await endpoints("b")).toEqual([]);
    const [row] = await db.select().from(pushSubscriptions);
    expect(row.label).toBe("iPhone · Safari"); // the label, never the raw User-Agent
  });

  it("subscribing twice with the same endpoint is one device (keys refreshed); several devices per user are fine", async () => {
    as("a");
    await subscribePushAction(sub("one"));
    await subscribePushAction({ ...sub("one"), keys: { ...keys, auth: "ZZZZZZZZZZZZZZZZ" } });
    await subscribePushAction(sub("two"));
    expect(await endpoints("a")).toEqual(["one", "two"]);
    expect((await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, sub("one").endpoint)))[0].auth).toBe("ZZZZZZZZZZZZZZZZ");
  });

  it("an endpoint that isn't a push service, or bad keys, is a clean error (no SSRF target gets stored)", async () => {
    as("a");
    for (const bad of [{ ...sub("x"), endpoint: "https://169.254.169.254/latest" }, { ...sub("x"), endpoint: "http://fcm.googleapis.com/x" }, { endpoint: sub("x").endpoint }, { ...sub("x"), keys: { p256dh: "x", auth: "y" } }, null, "nope"]) {
      expect(await subscribePushAction(bad)).toMatchObject({ ok: false, signedIn: true });
    }
    expect(await db.select().from(pushSubscriptions)).toHaveLength(0);
  });

  it("a device that moves to another account (shared browser) is re-owned, not duplicated", async () => {
    as("a");
    await subscribePushAction(sub("shared"));
    as("b");
    await subscribePushAction(sub("shared"));
    expect(await endpoints("a")).toEqual([]);
    expect(await endpoints("b")).toEqual(["shared"]);
  });

  it("unsubscribe and remove only ever touch my own devices", async () => {
    as("a");
    const mine = await subscribePushAction(sub("mine"));
    as("b");
    const theirs = await subscribePushAction(sub("theirs"));
    // b tries to remove a's device by endpoint and by id: nothing happens
    expect(await unsubscribePushAction({ endpoint: sub("mine").endpoint })).toMatchObject({ ok: true });
    const [aRow] = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, "a"));
    expect(aRow).toBeTruthy();
    expect(await removePushDeviceAction({ id: aRow.id })).toMatchObject({ ok: true });
    expect(await endpoints("a")).toEqual(["mine"]);
    // and each can remove their own
    expect(mine.ok && theirs.ok).toBe(true);
    expect(await removePushDeviceAction({ id: (theirs as { device: { id: string } }).device.id })).toMatchObject({ ok: true });
    expect(await endpoints("b")).toEqual([]);
    as("a");
    expect(await unsubscribePushAction({ endpoint: sub("mine").endpoint })).toMatchObject({ ok: true });
    expect(await endpoints("a")).toEqual([]);
    expect(await removePushDeviceAction({ id: "not-a-uuid" })).toMatchObject({ ok: false });
  });

  it("keeps only the newest 10 devices per user", async () => {
    for (let i = 0; i < 12; i++) await saveSubscription(db, "a", sub(`d${i}`), null, new Date(Date.UTC(2026, 0, 1, 0, i)));
    const got = await endpoints("a");
    expect(got).toHaveLength(10);
    expect(got).not.toContain("d0");
    expect(got).toContain("d11");
  });

  it("is rate limited (10 a minute) like the other writes", async () => {
    as("a");
    for (let i = 0; i < 10; i++) expect((await subscribePushAction(sub(`r${i}`))).ok).toBe(true);
    expect(await subscribePushAction(sub("r10"))).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/too many/i) });
  });

  it("test notification: without VAPID keys on the server it says so instead of failing", async () => {
    as("a");
    await subscribePushAction(sub("one"));
    expect(await sendTestPushAction()).toMatchObject({ ok: true, sent: 0, configured: false });
  });

  it("per-type Push channel: saved for the session user, validated, bell switch untouched", async () => {
    as("a");
    expect(await setPushPrefAction({ type: "friend_review", enabled: false })).toMatchObject({ ok: true, type: "friend_review", enabled: false });
    expect(await setPushPrefAction({ type: "bogus", enabled: false })).toMatchObject({ ok: false });
    expect(await setPushPrefAction({ type: "friend_review", enabled: "x" })).toMatchObject({ ok: false });
    expect(await db.select().from(notificationPrefs)).toMatchObject([{ userId: "a", type: "friend_review", enabled: true, pushEnabled: false }]);
    expect(await setPushPrefAction({ type: "friend_review", enabled: true })).toMatchObject({ ok: true });
    expect((await db.select().from(notificationPrefs))[0].pushEnabled).toBe(true);
  });
});
