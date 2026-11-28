"use client";

import { useEffect, useRef, useState } from "react";

type Tip = { x: number; y: number; bottom: number; name: string; source: string; note: string | null; icon: string };

/**
 * One tooltip for every score on the page (cards, rail, movie page). Elements opt in with `data-tip-name`,
 * `data-tip-source`, optional `data-tip-note`, and an inner `[data-tip-icon]` whose markup is shown beside the title.
 * Only `data-tip-name` is required: with no source and no icon it is a plain one-line hint (the rating stars' "adds it to Watched").
 * Works on hover, keyboard focus and tap.
 */
export function ScoreTips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let current: Element | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest("[data-tip-name]") : null);
    const show = (el: Element) => {
      const r = el.getBoundingClientRect();
      current = el;
      setPos(null);
      setTip({
        x: r.left + r.width / 2,
        y: r.top,
        bottom: r.bottom,
        name: el.getAttribute("data-tip-name") ?? "",
        source: el.getAttribute("data-tip-source") ?? "",
        note: el.getAttribute("data-tip-note"),
        icon: el.querySelector("[data-tip-icon]")?.innerHTML ?? "",
      });
    };
    const hide = () => {
      current = null;
      clearTimeout(timer);
      setTip(null);
    };
    const over = (e: MouseEvent) => {
      const el = find(e.target);
      if (el && el !== current) show(el);
    };
    const out = (e: MouseEvent) => {
      if (find(e.target)) hide();
    };
    const focusIn = (e: FocusEvent) => {
      const el = find(e.target);
      if (el) show(el);
    };
    const click = (e: MouseEvent) => {
      const el = find(e.target);
      if (el && matchMedia("(hover: none)").matches) {
        if (current === el) return hide();
        show(el);
        clearTimeout(timer);
        timer = setTimeout(hide, 4000);
      } else if (!el) hide();
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("mouseout", out);
    document.addEventListener("focusin", focusIn);
    document.addEventListener("focusout", hide);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("click", click, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mouseout", out);
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("click", click, true);
    };
  }, []);

  // Place after measuring: centered above the score, clamped to the viewport, flipped below if it would clip.
  useEffect(() => {
    if (!tip || !box.current) return;
    const w = box.current.offsetWidth;
    const h = box.current.offsetHeight;
    const x = Math.min(Math.max(8, tip.x - w / 2), window.innerWidth - w - 8);
    const above = tip.y - h - 10;
    setPos({ x: Math.round(x), y: Math.round(above < 8 ? tip.bottom + 10 : above) });
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={box}
      role="tooltip"
      style={{ transform: `translate(${pos?.x ?? 0}px, ${pos?.y ?? 0}px)`, opacity: pos ? 1 : 0 }}
      className="pointer-events-none fixed left-0 top-0 z-[100] flex max-w-[280px] flex-col gap-0.5 rounded-xl border border-line-3 bg-pop px-3 py-2.5 text-[13px] leading-snug text-fg-2 shadow-[0_14px_30px_-8px_rgb(0_0_0/0.8)] transition-opacity duration-100"
    >
      <span className="flex items-center gap-2">
        {tip.icon && <i aria-hidden className="block [&_svg]:size-4 [&_svg[viewBox='0_0_40_20']]:h-[14px] [&_svg[viewBox='0_0_40_20']]:w-7" dangerouslySetInnerHTML={{ __html: tip.icon }} />}
        <strong className="text-[13px] font-semibold text-fg">{tip.name}</strong>
      </span>
      {tip.source && <span>{tip.source}</span>}
      {tip.note && <em className="mt-1 border-t border-line-2 pt-1.5 not-italic text-accent-hi">{tip.note}</em>}
    </div>
  );
}
