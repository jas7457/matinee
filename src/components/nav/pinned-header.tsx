"use client";

import { useEffect, useRef } from "react";
import { FROST_FADE_HEADER, FROST_OFF, FROST_ON_HEADER } from "../frost";
import { observeStuck } from "../use-stuck";

/** The glass layer: the stuck filter bars' look (`frost.ts`), on phones once the page is scrolled. Transparent until then. */
const GLASS = `site-glass ${FROST_OFF} ${FROST_FADE_HEADER} ${FROST_ON_HEADER}`;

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
    if (!s || !h) return;
    return observeStuck(s, h, "data-pinned");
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
