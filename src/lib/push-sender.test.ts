import { beforeEach, describe, expect, it, vi } from "vitest";

const wp = vi.hoisted(() => ({ sendNotification: vi.fn() }));
// web-push 4 exports named functions only.
vi.mock("web-push", () => wp);

import { VAPID_PUBLIC_KEY } from "./push-config";
import { webPushSender } from "./push-delivery";

const target = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" } };

describe("webPushSender (web-push mocked: no real pushes in tests)", () => {
  beforeEach(() => {
    wp.sendNotification.mockReset();
    process.env.VAPID_PRIVATE_KEY = "priv";
    process.env.VAPID_SUBJECT = "mailto:admin@example.com";
  });

  it("signs with the VAPID subject / public key / private key and sends the payload with a TTL and timeout", async () => {
    wp.sendNotification.mockResolvedValue({ statusCode: 201 });
    expect(await webPushSender(target, '{"title":"x"}')).toEqual({ status: 201 });
    expect(wp.sendNotification).toHaveBeenCalledWith(target, '{"title":"x"}', expect.objectContaining({ vapidDetails: { subject: "mailto:admin@example.com", publicKey: VAPID_PUBLIC_KEY, privateKey: "priv" }, TTL: 86_400, timeout: 10_000 }));
  });

  it("maps the push service's error status (410 Gone) and network failures (0), never throws", async () => {
    wp.sendNotification.mockRejectedValueOnce(Object.assign(new Error("Gone"), { statusCode: 410 }));
    expect(await webPushSender(target, "{}")).toEqual({ status: 410 });
    wp.sendNotification.mockRejectedValueOnce(new Error("ECONNRESET"));
    expect(await webPushSender(target, "{}")).toEqual({ status: 0 });
  });
});

describe("the real web-push package", () => {
  it("exports the named functions the sender uses (v4 is ESM-only with no default export, which a mock would hide)", async () => {
    const real = await vi.importActual<Record<string, unknown>>("web-push");
    expect(typeof real.sendNotification).toBe("function");
    expect(real.default).toBeUndefined();
  });
});
