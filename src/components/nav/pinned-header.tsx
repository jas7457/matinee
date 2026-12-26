"use client";

import { useEffect, useRef } from "react";
import { FROST_FADE_HEADER, FROST_OFF, FROST_ON_HEADER } from "../frost";
import { observeStuck } from "../use-stuck";

/** The glass layer: the stuck filter bars' look (`frost.ts`), at every width once the page is scrolled. Transparent until then. */
const GLASS = `site-glass ${FROST_OFF} ${FROST_FADE_HEADER} ${FROST_ON_HEADER}`;

/**
 * The site header's shell, pinned at every width. The header is pinned to the top of the page (`position: sticky`, in the page flow, so
 * the elastic bounce of iOS and macOS trackpads moves it with the page; 60px row on a phone, 72px from 701px) and turns into frosted glass
 * once the page has scrolled (`data-pinned`, styles in globals.css): transparent at the very top, like the filter bars (`use-stuck.ts`).
 * A 1px sentinel at the top of the page + an IntersectionObserver, no scroll listener. The row's height is `--header-h`, and
 * `--stick-top` (safe area + row) is where the sticky filter bars stick, directly under it.
 *
 * `overlay` (movie and TV pages): the header floats over the hero artwork. Its wrapper is a zero-height sticky box and the header is
 * absolutely positioned inside it, so it takes no room in the page flow, yet it is pinned. `at` is how far the page must scroll
 * before the glass comes in (overlay headers wait until content reaches the header; the fixed hero artwork behind it doesn't move);
 * `atWide` is the same from 701px, where the hero is taller and the poster starts lower (defaults to `at`).
 */
export function PinnedHeader({ overlay = false, at = 4, atWide = at, accent, children }: { overlay?: boolean; at?: number; atWide?: number; accent?: string; children: React.ReactNode }) {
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
      <div
        ref={sentinel}
        aria-hidden
        style={{ "--at": `${at}px`, "--at-wide": `${atWide}px` } as React.CSSProperties}
        className="pointer-events-none absolute inset-x-0 top-[var(--at)] h-px min-[701px]:top-[var(--at-wide)]"
      />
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
