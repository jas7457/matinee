"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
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
 * A page that knows better than its URL which tab it belongs to (a list page of mine is Library) sets it with `setTabOverride`
 * (through `<TabOverride>`); it only applies where the path itself belongs to no tab.
 */
let tabOverride: Tab | null = null;
export function setTabOverride(tab: Tab | null) {
  if (tabOverride === tab) return;
  tabOverride = tab;
  listeners.forEach((l) => l());
}

/**
 * The current tab for this URL (Movies / TV / Search / Library / none). Reading the pathname may suspend on pages with dynamic
 * params, so the callers sit inside `<Suspense>`. Visiting a Movies or TV page remembers that side.
 */
export function useCurrentTab(): Tab | null {
  const fromPath = tabOfPath(usePathname());
  const override = useSyncExternalStore(
    subscribe,
    () => tabOverride,
    () => null,
  );
  const tab = fromPath ?? override;
  const side = sideOfTab(tab);
  useEffect(() => {
    if (side) remember(side);
  }, [side]);
  return tab;
}
