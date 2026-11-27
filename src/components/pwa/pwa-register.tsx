"use client";

import { useEffect } from "react";
import { captureInstallPrompt, isStandalone, registerServiceWorker, setAppBadge } from "@/lib/push-client";
import { launchRedirect, SIGN_IN_ATTEMPT_KEY } from "@/lib/pwa-launch";

/** Registers the service worker (push + offline page) and starts listening for the browser's "install app" prompt. Renders nothing. */
export function PwaRegister() {
  useEffect(() => {
    captureInstallPrompt();
    // An installed app opened onto a stale sign-in error (iOS restores the last URL) goes home instead.
    let attempted = false;
    try {
      attempted = sessionStorage.getItem(SIGN_IN_ATTEMPT_KEY) !== null;
    } catch {
      /* storage blocked */
    }
    const away = launchRedirect({ standalone: isStandalone(), pathname: location.pathname, search: location.search, attempted });
    if (away) {
      location.replace(away);
      return;
    }
    // Register, and look for a newer /sw.js now and whenever the app comes back to the front, so an old install picks up a fixed worker (the new one
    // skips waiting, claims the page and clears the old caches) without waiting for the browser's own schedule.
    let reg: ServiceWorkerRegistration | null = null;
    const go = () => void registerServiceWorker().then((r) => (reg = r));
    const recheck = () => document.visibilityState === "visible" && void reg?.update().catch(() => {});
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("load", go);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, []);
  return null;
}

/** The home-screen icon badge = the unread notification count (where the Badging API exists). The header renders this for signed-in users. */
export function AppBadge({ count }: { count: number }) {
  useEffect(() => setAppBadge(count), [count]);
  return null;
}
