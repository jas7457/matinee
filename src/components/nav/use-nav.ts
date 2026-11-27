"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { tabOfPath, type Tab } from "@/lib/nav";

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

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
 * params, so the callers sit inside `<Suspense>`.
 */
export function useCurrentTab(): Tab | null {
  const fromPath = tabOfPath(usePathname());
  const override = useSyncExternalStore(
    subscribe,
    () => tabOverride,
    () => null,
  );
  return fromPath ?? override;
}
