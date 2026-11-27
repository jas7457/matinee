"use client";

import { useEffect } from "react";
import type { Tab } from "@/lib/nav";
import { setTabOverride } from "./use-nav";

/** Rendered by a page whose URL says nothing about its tab (a list of mine is Library): marks `tab` current while it is on screen. */
export function TabOverride({ tab }: { tab: Tab }) {
  useEffect(() => {
    setTabOverride(tab);
    return () => setTabOverride(null);
  }, [tab]);
  return null;
}
