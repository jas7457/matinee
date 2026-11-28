"use client";

import { useEffect, useRef } from "react";
import { glowKey, glowVars, type GlowCard } from "@/lib/poster-glow";

const css = (v: Record<string, string>) => Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";");

/**
 * The browse pages' background (At Home, In Theaters, TV): a soft glow of the colours of the posters on screen, under a fine film grain and
 * a vignette (src/lib/poster-glow.ts picks the colours, `.poster-glow*` in globals.css draws it). Rendered inside the page's results
 * (`<main>`) as a fixed layer BEHIND the content; the body's own background is made transparent while it is present (the html's navy
 * stays under it).
 *
 * Two stacked "slots"; the hidden one is repainted with the new custom properties, then the visible one flips (opacity cross-fade, the old
 * one fades out while the new one fades in). No per-frame JS: IntersectionObservers on the cards (`[data-glow]`) say when something
 * changed, a 250ms debounce then reads the visible cards' rectangles once and asks the pure picker for the colours. Desktop hover leads.
 * Reduced motion: no drift, no fades (it just switches).
 */
export function PosterGlow() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    const main = el?.closest("main") ?? document.body;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const slots = Array.from(el.querySelectorAll<HTMLElement>(".poster-glow-slot"));
    let active = -1;
    let current = "";
    const visible = new Set<HTMLElement>();
    const watched = new Set<HTMLElement>();
    let hovered: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cardOf = (c: HTMLElement): GlowCard => {
      const r = c.getBoundingClientRect();
      return { id: c.dataset.glow ?? "", dominant: c.dataset.glowC, accent: c.dataset.glowA, x: r.left, y: r.top, w: r.width, h: r.height };
    };

    function apply() {
      timer = undefined;
      const vp = { w: document.documentElement.clientWidth, h: window.innerHeight };
      const vars = glowVars([...visible].map(cardOf), vp, hovered ? cardOf(hovered) : null);
      const key = glowKey(vars);
      if (key === current) return;
      current = key;
      active = active === 0 ? 1 : 0;
      slots[active]?.setAttribute("style", css(vars));
      el!.dataset.active = String(active);
    }
    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(apply, ms);
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const t = e.target as HTMLElement;
          if (e.isIntersecting) visible.add(t);
          else visible.delete(t);
        }
        schedule(250);
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    // Cards come and go (endless scroll, filters remount the list): watch what is there, forget what left.
    function scan() {
      main.querySelectorAll<HTMLElement>("[data-glow]").forEach((c) => {
        if (!watched.has(c)) {
          watched.add(c);
          io.observe(c);
        }
      });
      for (const c of watched) {
        if (!c.isConnected) {
          watched.delete(c);
          visible.delete(c);
          io.unobserve(c);
          if (hovered === c) hovered = null;
        }
      }
    }
    let scanTimer: ReturnType<typeof setTimeout> | undefined;
    const mo = new MutationObserver(() => {
      if (scanTimer) return;
      scanTimer = setTimeout(() => {
        scanTimer = undefined;
        scan();
      }, 150);
    });
    mo.observe(main, { childList: true, subtree: true });
    scan();
    schedule(300);

    const canHover = window.matchMedia("(hover: hover)").matches;
    const over = (e: Event) => {
      const c = (e.target as Element).closest<HTMLElement>("[data-glow]");
      if (c === hovered) return;
      hovered = c;
      schedule(c ? 350 : 500);
    };
    if (canHover) main.addEventListener("mouseover", over, { passive: true });

    return () => {
      if (timer) clearTimeout(timer);
      if (scanTimer) clearTimeout(scanTimer);
      io.disconnect();
      mo.disconnect();
      main.removeEventListener("mouseover", over);
    };
  }, []);

  return (
    <div ref={root} aria-hidden data-active="-1" className="poster-glow">
      <div className="poster-glow-slot" />
      <div className="poster-glow-slot" />
    </div>
  );
}
