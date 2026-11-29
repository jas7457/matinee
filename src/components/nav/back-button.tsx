"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { type BackWindow, fallbackFor, performBack, showsBack } from "@/lib/back-nav";
import { confirmLeave } from "@/lib/settings-dirty";
import { installNavDepth, navDepth, resetNavDepth, subscribeNavDepth } from "@/lib/nav-depth";
import { ChevronLeft } from "../icons";

const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as { standalone?: boolean }).standalone === true;
const noop = () => () => {};

/**
 * ‹ Back for the installed app (iPhone / iPad home screen), which has no back button or swipe-back. Like Safari's back button and an
 * iOS navigation stack, it steps back through where you've been in this launch (filters included: they live in the URL), on every
 * page, tabs too, and disappears on the page you launched on. Opened straight onto a detail page (a notification, a shared link),
 * there's nothing behind it, so Back goes to that page's parent instead (replacing it, so you don't bounce between the two).
 * Safety net (`performBack`): if the browser has nothing behind this entry (its depth stamp was stale) the depth is reset to 0 and the
 * page's parent opens instead (a tab root just loses the button). Decided up front from `navigation.canGoBack` when the browser has the
 * Navigation API, else by waiting 1.5 s for a popstate (cancelled by popstate / pagehide / a URL change). Every visible Back does something.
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
    if (!confirmLeave()) return; // unsaved Settings edits: ask first (a router exit, so the link-click guard never sees it)
    if (!canGoBack) return router.replace(fallbackFor(pathname));
    performBack(pathname, router, window as unknown as BackWindow, resetNavDepth);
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
