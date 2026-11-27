import { describe, expect, it } from "vitest";
import { isPushEndpoint, pushRemoveInput, pushSubscribeInput, pushUnsubscribeInput, setPushPrefInput } from "./push-validation";

const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
const ok = { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", keys };

describe("push endpoints", () => {
  it("accepts the real push services over https", () => {
    for (const e of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/QGx", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x", "https://android.googleapis.com/gcm/send/x"]) expect(isPushEndpoint(e), e).toBe(true);
  });
  it("rejects everything else: other hosts, internal addresses, http, credentials, odd ports, junk", () => {
    for (const e of ["http://fcm.googleapis.com/x", "https://example.com/push", "https://localhost/x", "https://127.0.0.1/x", "https://169.254.169.254/latest/meta-data", "https://fcm.googleapis.com.evil.com/x", "https://evilgoogleapis.com/x", "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "javascript:alert(1)", "not a url", ""]) expect(isPushEndpoint(e), e).toBe(false);
  });
});

describe("push inputs", () => {
  it("accepts a browser's PushSubscription JSON and drops unknown keys (a smuggled userId)", () => {
    const r = pushSubscribeInput.parse({ ...ok, userId: "someone-else", expirationTime: null });
    expect(r).toEqual(ok);
  });
  it("rejects bad endpoints, missing or malformed keys, over-long values", () => {
    expect(pushSubscribeInput.safeParse({ ...ok, endpoint: "https://evil.example/x" }).success).toBe(false);
    expect(pushSubscribeInput.safeParse({ endpoint: ok.endpoint }).success).toBe(false);
    expect(pushSubscribeInput.safeParse({ ...ok, keys: { ...keys, auth: "a b" } }).success).toBe(false);
    expect(pushSubscribeInput.safeParse({ ...ok, keys: { ...keys, p256dh: "short" } }).success).toBe(false);
    expect(pushSubscribeInput.safeParse({ ...ok, endpoint: `https://fcm.googleapis.com/${"a".repeat(2100)}` }).success).toBe(false);
    expect(pushSubscribeInput.safeParse(null).success).toBe(false);
  });
  it("unsubscribe / remove / per-type pref", () => {
    expect(pushUnsubscribeInput.safeParse({ endpoint: ok.endpoint }).success).toBe(true);
    expect(pushUnsubscribeInput.safeParse({ endpoint: "https://evil.example" }).success).toBe(false);
    expect(pushRemoveInput.safeParse({ id: "not-a-uuid" }).success).toBe(false);
    expect(pushRemoveInput.safeParse({ id: "11111111-1111-4111-8111-111111111111" }).success).toBe(true);
    expect(setPushPrefInput.safeParse({ type: "friend_review", enabled: false }).success).toBe(true);
    expect(setPushPrefInput.safeParse({ type: "made_up", enabled: false }).success).toBe(false);
    expect(setPushPrefInput.safeParse({ type: "friend_review", enabled: "no" }).success).toBe(false);
  });
});
