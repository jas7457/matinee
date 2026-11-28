"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { fallbackFor, showsBack } from "@/lib/back-nav";
import { ChevronLeft } from "../icons";

/** Set once this tab session has navigated inside the app (so there's somewhere to go back to). */
const KEY = "matinee_nav";
let firstPath: string | null = null;

/**
 * ‹ Back for the installed app (iPhone / iPad home screen), which has no back button or swipe-back. Hidden everywhere else by CSS
 * (`.back-btn` shows only under `@media (display-mode: standalone)`), and on the tab roots. It goes back in history, so the list you
 * came from keeps its filters (they live in the URL); with no in-app history (opened from a notification) it goes to the page's parent.
 */
export function BackButton() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (firstPath === null) firstPath = pathname;
    else if (pathname !== firstPath) {
      try {
        sessionStorage.setItem(KEY, "1");
      } catch {
        /* storage blocked */
      }
    }
  }, [pathname]);

  if (!showsBack(pathname)) return null;

  function back() {
    let navigated = false;
    try {
      navigated = sessionStorage.getItem(KEY) === "1";
    } catch {
      /* storage blocked */
    }
    if (!navigated) return router.push(fallbackFor(pathname));
    const before = location.href;
    router.back();
    // Nothing to go back to (the first page of this session): go to the parent instead.
    setTimeout(() => {
      if (location.href === before) router.push(fallbackFor(pathname));
    }, 350);
  }

  return (
    <button type="button" onClick={back} aria-label="Back" className="back-btn hit press -ml-2 -mr-1 hidden size-10 shrink-0 place-items-center rounded-full text-fg">
      <ChevronLeft className="size-6" strokeWidth={2} />
    </button>
  );
}
