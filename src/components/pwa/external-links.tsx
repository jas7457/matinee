"use client";

import { useEffect } from "react";
import { canOpenInSafari, currentIosEnv, safariUrlForLink } from "@/lib/ios-safari";

type ClickLike = {
  defaultPrevented: boolean;
  button: number;
  target: { closest?: (selector: string) => { href?: string; hasAttribute: (name: string) => boolean } | null } | null;
  preventDefault: () => void;
};

/** One click: an out-of-scope http(s) link → preventDefault and `go(x-safari-…)`; returns whether it took over. Anything else is left alone. */
export function openExternalInSafari(e: ClickLike, base: { href: string; origin: string }, go: (url: string) => void): boolean {
  if (e.defaultPrevented || e.button !== 0) return false;
  const a = e.target?.closest?.("a[href]");
  if (!a?.href || a.hasAttribute("download")) return false;
  const url = safariUrlForLink(a.href, base);
  if (!url) return false;
  e.preventDefault();
  go(url);
  return true;
}

/**
 * Installed iPhone app only: every out-of-scope link (IMDb, Netflix, TMDB, the trailer's YouTube link …) is opened through `x-safari-https://`, so it
 * lands in Safari whatever the default browser is (iOS's own handoff fails for a non-Safari default, see src/lib/ios-safari.ts). One delegated click
 * handler for the whole app; normal browsers, Android and iOS < 17 never attach it, and in-scope links are never touched. Renders nothing.
 */
export function ExternalLinks() {
  useEffect(() => {
    if (!canOpenInSafari(currentIosEnv())) return;
    const onClick = (e: MouseEvent) => void openExternalInSafari(e as unknown as ClickLike, location, (url) => location.assign(url));
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}
