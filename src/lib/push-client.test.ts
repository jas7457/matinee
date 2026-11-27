import { describe, expect, it } from "vitest";
import { deviceNoun, isIOSDevice, isIOSSafari, pushSupport, urlBase64ToUint8Array } from "./push-client";
import { deviceLabel, refOf } from "./push-subscriptions";

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const caps = { hasServiceWorker: true, hasPushManager: true, hasNotification: true };

describe("iOS detection", () => {
  it("iPhone Safari vs other iOS browsers vs iPadOS posing as a Mac", () => {
    expect(isIOSDevice(IPHONE_SAFARI)).toBe(true);
    expect(isIOSSafari(IPHONE_SAFARI)).toBe(true);
    expect(isIOSSafari(IPHONE_CHROME)).toBe(false);
    expect(isIOSDevice(IPAD_DESKTOP_UA, 5)).toBe(true);
    expect(isIOSDevice(IPAD_DESKTOP_UA, 0)).toBe(false);
    expect(isIOSDevice(MAC_CHROME)).toBe(false);
    expect(isIOSSafari(ANDROID_CHROME)).toBe(false);
  });
  it("deviceNoun", () => {
    expect([IPHONE_SAFARI, IPAD_DESKTOP_UA, ANDROID_CHROME, MAC_CHROME].map((u, i) => deviceNoun(u, i === 1 ? 5 : 0))).toEqual(["iPhone", "iPad", "phone", "browser"]);
  });
});

describe("pushSupport", () => {
  it("on iOS push only works from the installed (standalone) app", () => {
    expect(pushSupport({ ua: IPHONE_SAFARI, standalone: false, ...caps })).toBe("ios-needs-install");
    expect(pushSupport({ ua: IPHONE_SAFARI, standalone: true, ...caps })).toBe("supported");
    // an iPhone tab reports no PushManager at all: still the install explanation, not "unsupported"
    expect(pushSupport({ ua: IPHONE_SAFARI, standalone: false, hasServiceWorker: true, hasPushManager: false, hasNotification: false })).toBe("ios-needs-install");
  });
  it("elsewhere it needs service workers, the Push API and Notification", () => {
    expect(pushSupport({ ua: MAC_CHROME, standalone: false, ...caps })).toBe("supported");
    expect(pushSupport({ ua: MAC_CHROME, standalone: false, ...caps, hasPushManager: false })).toBe("unsupported");
    expect(pushSupport({ ua: ANDROID_CHROME, standalone: false, ...caps, hasNotification: false })).toBe("unsupported");
  });
});

describe("keys and device labels", () => {
  it("urlBase64ToUint8Array decodes a VAPID public key to its 65 bytes", () => {
    const key = "BAjoZttDHHbW70BxudSll4XUhMMevHxvvfAAUc5Y0PoT-6--B1AQ_PWX8LRp_HxaCDuA0HqoM_D2MsCuUpsnSKo";
    const bytes = urlBase64ToUint8Array(key);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4);
  });
  it("labels devices from the User-Agent; never stores the raw string", () => {
    expect(deviceLabel(IPHONE_SAFARI)).toBe("iPhone · Safari");
    expect(deviceLabel(MAC_CHROME)).toBe("Chrome on Mac");
    expect(deviceLabel(ANDROID_CHROME)).toBe("Chrome on Android");
    expect(deviceLabel(null)).toBe("Browser");
    expect(deviceLabel("curl/8")).toBe("Browser");
  });
  it("ref is a stable 16-hex id of the endpoint", () => {
    expect(refOf("https://fcm.googleapis.com/x")).toMatch(/^[0-9a-f]{16}$/);
    expect(refOf("a")).toBe(refOf("a"));
    expect(refOf("a")).not.toBe(refOf("b"));
  });
});
