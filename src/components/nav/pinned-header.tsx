"use client";

import { useEffect, useRef } from "react";
import { isStuck } from "@/lib/sticky-state";

/** Scrolled (phones): the stuck filter bars' glass (`STUCK_BAR`): navy 55% + blur + hairline. Transparent until then. */
const GLASS =
  "site-glass border-b border-transparent bg-[rgb(9_13_32/0)] backdrop-blur-0 backdrop-saturate-100 transition-[background-color,border-color,backdrop-filter] duration-[180ms] ease-out motion-reduce:transition-none max-[700px]:group-data-[pinned]/h:border-line max-[700px]:group-data-[pinned]/h:bg-[rgb(9_13_32/0.55)] max-[700px]:group-data-[pinned]/h:backdrop-blur-[20px] max-[700px]:group-data-[pinned]/h:backdrop-saturate-[1.8]";

/**
 * The site header's shell. On a phone (≤700px) the header is pinned to the top of the page (`position: sticky`, in the page flow, so iOS's
 * rubber band moves it with the page) and turns into frosted glass once the page has scrolled (`data-pinned`, styles in globals.css):
 * transparent at the very top, like the filter bars (`use-stuck.ts`). A 1px sentinel at the top of the page + an IntersectionObserver,
 * no scroll listener. From 701px nothing is pinned and nothing changes.
 *
 * `overlay` (movie and TV pages): the header floats over the hero artwork. Its wrapper is a zero-height sticky box and the header is
 * absolutely positioned inside it, so it takes no room in the page flow, yet it is pinned on a phone. `at` is how far the page must scroll
 * before the glass comes in (overlay headers wait until content reaches the header; the fixed hero artwork behind it doesn't move).
 */
export function PinnedHeader({ overlay = false, at = 4, accent, children }: { overlay?: boolean; at?: number; accent?: string; children: React.ReactNode }) {
  const sentinel = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const s = sentinel.current;
    const h = header.current;
    if (!s || !h || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => {
      if (isStuck({ isIntersecting: e.isIntersecting, top: e.boundingClientRect.top, rootTop: e.rootBounds?.top ?? 0 })) h.setAttribute("data-pinned", "");
      else h.removeAttribute("data-pinned");
    });
    io.observe(s);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <div ref={sentinel} aria-hidden style={{ top: at }} className="pointer-events-none absolute inset-x-0 h-px" />
      <div className="site-pin">
        <header
          ref={header}
          style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined}
          className={`group/h site-header pt-[env(safe-area-inset-top)] ${overlay ? "absolute inset-x-0 top-0 z-30" : "relative"}`}
        >
          {overlay && <i aria-hidden className="site-scrim" />}
          <i aria-hidden className={GLASS} />
          {children}
        </header>
      </div>
    </>
  );
}
