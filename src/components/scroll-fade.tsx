"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Put inside a sideways-scrolling row of pills / tabs (class `fade-x` or `pill-row`): keeps the row's edge fades honest. A fade shows only
 * on the side that has more to scroll to (`--fl` left, `--fr` right, in px), so the first and the last pill are never dimmed when
 * the row rests at its start / end. Renders nothing visible. Inside a `<ul>` / `<ol>` row wrap it in `<li hidden aria-hidden>` (a bare span there is
 * invalid HTML): the row is then the list.
 */
export function ScrollFade() {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const parent = mark.current?.parentElement;
    const row = parent?.tagName === "LI" ? parent.parentElement : parent;
    if (!row) return;
    const sync = () => {
      const max = row.scrollWidth - row.clientWidth;
      row.style.setProperty("--fl", row.scrollLeft > 2 ? "24px" : "0px");
      row.style.setProperty("--fr", row.scrollLeft < max - 2 ? "24px" : "0px");
    };
    sync();
    row.addEventListener("scroll", sync, { passive: true });
    const ro = new ResizeObserver(sync);
    ro.observe(row);
    return () => {
      row.removeEventListener("scroll", sync);
      ro.disconnect();
    };
  }, []);
  return <span ref={mark} hidden />;
}
