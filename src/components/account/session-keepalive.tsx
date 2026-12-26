"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";
import { KEEPALIVE_KEY, keepAliveDue } from "@/lib/session-refresh";

/**
 * Signed in only (rendered by the avatar menu): about once a day, asks `/api/auth/get-session` to renew the session, which
 * extends it to a full year and rewrites the cookie in the same response. Also on returning to the tab / app. See
 * `src/lib/session-refresh.ts`.
 */
export function SessionKeepAlive() {
  useEffect(() => {
    const ping = () => {
      let last: string | null = null;
      try {
        last = localStorage.getItem(KEEPALIVE_KEY);
      } catch {}
      if (!keepAliveDue(last, Date.now())) return;
      authClient
        .getSession()
        .then((r) => {
          if (!r.data) return; // signed out elsewhere or failed: try again next time
          try {
            localStorage.setItem(KEEPALIVE_KEY, String(Date.now()));
          } catch {}
        })
        .catch(() => {});
    };
    ping();
    const onShow = () => document.visibilityState === "visible" && ping();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);
  return null;
}
