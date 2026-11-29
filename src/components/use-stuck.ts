"use client";

import { useEffect, useRef } from "react";
import { isStuck } from "@/lib/sticky-state";

/**
 * Sticky filter bars: transparent in their normal place, frosted glass only while stuck to the top (`STUCK_BAR` classes). Put the
 * `sentinel` div right above the bar; an IntersectionObserver on it sets `data-stuck` on the bar (no scroll listener, no re-render).
 */
export function useStuck() {
  const sentinel = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const s = sentinel.current;
    const b = bar.current;
    if (!s || !b || typeof IntersectionObserver === "undefined") return;
    // The bar sticks at `top: var(--stick-top)` (the status-bar area + the pinned phone header): read it back as pixels so the observed area starts there.
    const top = Math.round(parseFloat(getComputedStyle(b).top) || 0);
    const io = new IntersectionObserver(
      ([e]) => {
        if (isStuck({ isIntersecting: e.isIntersecting, top: e.boundingClientRect.top, rootTop: e.rootBounds?.top ?? top })) b.setAttribute("data-stuck", "");
        else b.removeAttribute("data-stuck");
      },
      { rootMargin: `-${top}px 0px 0px 0px` },
    );
    io.observe(s);
    return () => io.disconnect();
  }, []);
  return { sentinel, bar };
}

/** The bar's classes: no fill / border until stuck, then navy 55% + blur + hairline. */
export const STUCK_BAR =
  "sticky-bar sticky top-[var(--stick-top)] z-40 border-b border-transparent bg-[rgb(9_13_32/0)] backdrop-blur-0 backdrop-saturate-100 transition-[background-color,border-color,backdrop-filter] duration-[180ms] ease-out motion-reduce:transition-none data-[stuck]:border-line data-[stuck]:bg-[rgb(9_13_32/0.55)] data-[stuck]:backdrop-blur-[20px] data-[stuck]:backdrop-saturate-[1.8]";
