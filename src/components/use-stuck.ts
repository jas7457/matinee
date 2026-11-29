"use client";

import { useEffect, useRef } from "react";
import { isStuck } from "@/lib/sticky-state";
import { FROST_FADE_BAR, FROST_OFF, FROST_ON_BAR } from "./frost";

/**
 * Watches a 1px sentinel and sets `attr` on `el` while the sentinel has scrolled out through the top of the viewport (= the sticky `el`
 * is stuck). No scroll listener. The sentinels carry their own offset in CSS (`STUCK_SENTINEL`), so the observer holds no pixel value
 * that could go stale; its only margin extends the root far BELOW the viewport (`BELOW`), so a sentinel that starts below the fold
 * counts as "in view" and a jump past it (End key, anchor, scrollTo) still crosses the top edge and is reported. Fades (`data-fade` on `el`, which the glass classes need for their transition) come on a couple of frames after
 * the first observation, so a page that loads (or comes back with Back) already scrolled shows the glass at once instead of fading in.
 */
const BELOW = "0px 0px 100000px 0px";

export function observeStuck(sentinel: Element, el: HTMLElement, attr: "data-stuck" | "data-pinned"): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  let raf = 0;
  let first = true;
  const io = new IntersectionObserver(
    (entries) => {
      const e = entries[entries.length - 1]; // the latest state of the batch
      if (isStuck({ isIntersecting: e.isIntersecting, top: e.boundingClientRect.top, rootTop: e.rootBounds?.top ?? 0 })) el.setAttribute(attr, "");
      else el.removeAttribute(attr);
      if (first) {
        first = false;
        raf = requestAnimationFrame(() => {
          raf = requestAnimationFrame(() => el.setAttribute("data-fade", ""));
        });
      }
    },
    { rootMargin: BELOW },
  );
  io.observe(sentinel);
  return () => {
    cancelAnimationFrame(raf);
    io.disconnect();
  };
}

/**
 * Sticky filter bars: transparent in their normal place, frosted glass only while stuck to the top (`STUCK_BAR` classes). Put a
 * `STUCK_SENTINEL` div right above the bar; the bar gets `data-stuck` while stuck (no re-render).
 */
export function useStuck() {
  const sentinel = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const s = sentinel.current;
    const b = bar.current;
    if (!s || !b) return;
    return observeStuck(s, b, "data-stuck");
  }, []);
  return { sentinel, bar };
}

/**
 * The sentinel above a sticky bar. The bar sticks at `top: var(--stick-top)` (status-bar area + the pinned phone header, which changes
 * with the viewport: rotating a phone to landscape drops the header), so the sentinel is shifted up by that same variable instead of the
 * observer being inset by a pixel value read once: CSS keeps it right at any size. The extra 1px makes it leave the viewport exactly when
 * the bar starts to move.
 */
export const STUCK_SENTINEL = "pointer-events-none relative -mb-px h-px top-[calc(-1*var(--stick-top)_-_1px)]";

/** The bar's classes: no fill / border until stuck, then navy 55% + blur + hairline (see frost.ts). */
export const STUCK_BAR = `sticky-bar sticky top-[var(--stick-top)] z-40 ${FROST_OFF} ${FROST_FADE_BAR} ${FROST_ON_BAR}`;
