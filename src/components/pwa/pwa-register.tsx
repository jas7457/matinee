"use client";

import { useEffect } from "react";
import { captureInstallPrompt, registerServiceWorker, setAppBadge } from "@/lib/push-client";

/** Registers the service worker (push + offline page) and starts listening for the browser's "install app" prompt. Renders nothing. */
export function PwaRegister() {
  useEffect(() => {
    captureInstallPrompt();
    const go = () => void registerServiceWorker();
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => window.removeEventListener("load", go);
  }, []);
  return null;
}

/** The home-screen icon badge = the unread notification count (where the Badging API exists). The header renders this for signed-in users. */
export function AppBadge({ count }: { count: number }) {
  useEffect(() => setAppBadge(count), [count]);
  return null;
}
