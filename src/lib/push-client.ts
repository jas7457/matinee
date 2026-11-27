/**
 * Browser-side helpers for the PWA and web push (no server imports, nothing runs at import time except the early install-prompt listener, which
 * `PwaRegister` starts). Pure functions take the user agent / flags as arguments so they are tested without a browser (push-client.test.ts).
 */
import { VAPID_PUBLIC_KEY } from "./push-config";

/** iPhone / iPad (iPadOS 13+ reports itself as a Mac with touch). */
export function isIOSDevice(ua: string, maxTouchPoints = 0): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
}
/** Safari proper on iOS (not Chrome / Firefox / Edge for iOS, whose "Add to Home Screen" lives elsewhere). */
export function isIOSSafari(ua: string, maxTouchPoints = 0): boolean {
  return isIOSDevice(ua, maxTouchPoints) && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua);
}

export type PushSupport = "supported" | "ios-needs-install" | "unsupported";
/** Can this browser do web push? On iOS it only works from the Home Screen app (iOS 16.4+), so a Safari tab is "ios-needs-install". */
export function pushSupport(env: { ua: string; maxTouchPoints?: number; standalone: boolean; hasServiceWorker: boolean; hasPushManager: boolean; hasNotification: boolean }): PushSupport {
  const ios = isIOSDevice(env.ua, env.maxTouchPoints ?? 0);
  if (ios && !env.standalone) return "ios-needs-install";
  return env.hasServiceWorker && env.hasPushManager && env.hasNotification ? "supported" : "unsupported";
}

/** "iPhone", "iPad" or "device" for "On for this iPhone". */
export function deviceNoun(ua: string, maxTouchPoints = 0): string {
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) return "phone";
  return "browser";
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** The same short id the server computes for an endpoint (sha-256, first 16 hex characters), to find this browser's row in the device list. */
export async function endpointRef(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

/** Register the service worker (idempotent; the browser re-checks /sw.js on every load because it is served with no-cache). */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  } catch {
    return null;
  }
}

/** Subscribe this browser (the permission prompt appears here, so call it from a tap). Returns the JSON the server action takes. */
export async function subscribeThisDevice(): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } }> {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) }));
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("The browser gave an incomplete subscription.");
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** The app icon badge (Badging API) = unread notifications. Silent where it isn't supported. */
export function setAppBadge(count: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (count > 0) void nav.setAppBadge?.(count)?.catch(() => {});
    else void nav.clearAppBadge?.()?.catch(() => {});
  } catch {
    /* not supported */
  }
}

/* The Chromium "Install app" prompt arrives once, early: keep it for whichever card wants it. */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let installEvent: InstallEvent | null = null;
const listeners = new Set<() => void>();
export function captureInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvent = e as InstallEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    installEvent = null;
    listeners.forEach((l) => l());
  });
}
export const subscribeInstall = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const canPromptInstall = () => installEvent !== null;
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const e = installEvent;
  if (!e) return "unavailable";
  installEvent = null;
  listeners.forEach((l) => l());
  await e.prompt();
  return (await e.userChoice).outcome;
}
