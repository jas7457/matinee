import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ session: null as null | { id: string }, saved: [] as unknown[], limit: false }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("@/lib/push-subscriptions", () => ({ saveSubscription: async (_db: unknown, userId: string, sub: unknown, ua: unknown) => void h.saved.push({ userId, sub, ua }) }));
vi.mock("@/lib/rate-limit", async () => {
  class RateLimitError extends Error {}
  return { RateLimitError, checkRate: async () => { if (h.limit) throw new RateLimitError(); } };
});

import { POST } from "./route";

const body = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
const call = (init: { body?: unknown; headers?: Record<string, string> } = {}) =>
  POST(new Request("https://matinee.test/api/push/subscription", { method: "POST", headers: { "content-type": "application/json", ...init.headers }, body: JSON.stringify(init.body ?? body) }));

describe("POST /api/push/subscription (the service worker's re-subscribe)", () => {
  beforeEach(() => {
    h.session = { id: "a" };
    h.saved = [];
    h.limit = false;
  });

  it("saves the renewed subscription for the session user", async () => {
    const r = await call({ headers: { origin: "https://matinee.test", "user-agent": "UA" } });
    expect(r.status).toBe(200);
    expect(h.saved).toEqual([{ userId: "a", sub: body, ua: "UA" }]);
  });
  it("401 when signed out, 403 for a foreign Origin, 415 without a JSON content type, 400 for a bad body, 429 over the limit", async () => {
    h.session = null;
    expect((await call()).status).toBe(401);
    h.session = { id: "a" };
    expect((await call({ headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await call({ headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await call({ body: { endpoint: "https://evil.example/x", keys: body.keys } })).status).toBe(400);
    h.limit = true;
    expect((await call()).status).toBe(429);
    expect(h.saved).toHaveLength(0);
  });
});
