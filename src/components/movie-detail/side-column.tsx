"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { sideColumnFits } from "@/lib/side-column";

/**
 * The right-hand column of a movie / TV page (from 1180px): sticks just under the pinned header while the page scrolls, but only when
 * the whole column fits below the header (`sideColumnFits`); a taller one scrolls with the page, so none of it is ever unreachable.
 * Measured here (no re-render: it toggles `data-fits` on the element; the CSS does the sticking), on resize and whenever the column's
 * content changes size. Before hydration it is not sticky, which changes no layout.
 */
export function SideColumn({ children }: { children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const measure = () => {
      const headerBottom = document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
      const fits = sideColumnFits({ height: node.offsetHeight, headerBottom: Math.max(0, Math.round(headerBottom)), viewportHeight: window.innerHeight });
      if (fits) node.setAttribute("data-fits", "");
      else node.removeAttribute("data-fits");
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return (
    <div ref={el} className="top-[calc(var(--stick-top)+24px)] min-[1180px]:data-[fits]:sticky">
      {children}
    </div>
  );
}
