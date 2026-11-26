"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { TV_ENABLED } from "@/lib/features";
import { readSide, sideCookie, sideOfTab, tabOfPath, type Side, type Tab } from "@/lib/nav";

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

/** The remembered side (`matinee_side` cookie). null on the server and before there is one. */
export function useRememberedSide(): Side | null {
  return useSyncExternalStore(
    subscribe,
    () => readSide(document.cookie),
    () => null,
  );
}

function remember(side: Side) {
  if (readSide(document.cookie) === side) return;
  document.cookie = sideCookie(side);
  listeners.forEach((l) => l());
}

/**
 * The current tab for this URL (Movies / TV / Search / Library / none). Reading the pathname may suspend on pages with dynamic
 * params, so the callers sit inside `<Suspense>`. Visiting a Movies or TV page remembers that side (when the TV side is on).
 */
export function useCurrentTab(): Tab | null {
  const tab = tabOfPath(usePathname(), TV_ENABLED);
  const side = TV_ENABLED ? sideOfTab(tab) : null;
  useEffect(() => {
    if (side) remember(side);
  }, [side]);
  return tab;
}
