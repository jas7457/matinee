"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { fallbackFor, showsBack } from "@/lib/back-nav";
import { installNavDepth, navDepth, resetNavDepth, subscribeNavDepth } from "@/lib/nav-depth";
import { ChevronLeft } from "../icons";

const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as { standalone?: boolean }).standalone === true;
const noop = () => () => {};
/** history.back() answers with a popstate within a few ms; none after this long means there was no entry behind this one. */
const BACK_WAIT_MS = 600;

/**
 * ‹ Back for the installed app (iPhone / iPad home screen), which has no back button or swipe-back. Like Safari's back button and an
 * iOS navigation stack, it steps back through where you've been in this launch (filters included: they live in the URL), on every
 * page, tabs too, and disappears on the page you launched on. Opened straight onto a detail page (a notification, a shared link),
 * there's nothing behind it, so Back goes to that page's parent instead (replacing it, so you don't bounce between the two).
 * Safety net: if Back is tapped and the browser doesn't move (no popstate: the entry has nowhere to go back to, e.g. its depth stamp was
 * stale), the depth is reset to 0 and the page's parent opens instead (a tab root just loses the button). Every visible Back does something.
 * Hidden outside the installed app by CSS (`.back-btn` shows only under `@media (display-mode: standalone)`).
 */
export function BackButton() {
  const pathname = usePathname();
  const router = useRouter();
  const on = useSyncExternalStore(noop, standalone, () => false);
  useEffect(() => {
    if (on) installNavDepth();
  }, [on]);
  const depth = useSyncExternalStore(subscribeNavDepth, navDepth, () => 0);

  if (!on) return null;
  const canGoBack = depth > 0;
  if (!canGoBack && !showsBack(pathname)) return null;

  const goBack = () => {
    if (!canGoBack) return router.replace(fallbackFor(pathname));
    let moved = false;
    const onPop = () => {
      moved = true;
    };
    window.addEventListener("popstate", onPop, { once: true });
    router.back();
    setTimeout(() => {
      window.removeEventListener("popstate", onPop);
      if (moved) return;
      resetNavDepth();
      const here = window.location.pathname;
      if (showsBack(here)) router.replace(fallbackFor(here));
    }, BACK_WAIT_MS);
  };

  return (
    <button
      type="button"
      onClick={goBack}
      aria-label="Back"
      className="back-btn hit press -ml-2 -mr-1 hidden size-10 shrink-0 place-items-center rounded-full text-fg"
    >
      <ChevronLeft className="size-6" strokeWidth={2} />
    </button>
  );
}
