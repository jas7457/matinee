"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Put inside a sideways-scrolling nav: on load, scrolls the nav (never the page) so the `aria-current` item is visible, centered
 * when it was off-screen (phones: the profile's active tab can sit past the right edge).
 */
export function ScrollToCurrent() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const nav = ref.current?.parentElement;
    const cur = nav?.querySelector<HTMLElement>('[aria-current]');
    if (!nav || !cur) return;
    const left = cur.offsetLeft - nav.offsetLeft;
    if (left >= nav.scrollLeft && left + cur.offsetWidth <= nav.scrollLeft + nav.clientWidth) return;
    nav.scrollTo({ left: Math.max(0, left - (nav.clientWidth - cur.offsetWidth) / 2), behavior: "instant" });
  }, []);
  return <span ref={ref} hidden />;
}
