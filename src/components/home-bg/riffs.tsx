"use client";

import { useEffect, useRef } from "react";
import type { RiffVariant } from "@/lib/home-bg";
import { riffKey, riffVars, type RiffCard, type RiffVars } from "@/lib/home-bg-riffs";

/** Variants whose slot is anchored to the page (it scrolls with its card / row); the others are one fixed full-screen layer. */
const DOC: RiffVariant[] = ["aurora-spotlight", "aurora-band"];

const css = (v: RiffVars) => Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";");

/**
 * `?bg=aurora-soft|aurora-spotlight|aurora-edges|aurora-band|aurora-grain`: riffs on the aurora (see src/lib/home-bg-riffs.ts for what each
 * picks). One engine for all of them, the same mechanism as the aurora: two stacked "slots"; the hidden one is repainted with the new
 * custom properties, then the visible one flips (opacity cross-fade, the old one fades out while the new one fades in). No per-frame JS:
 * IntersectionObservers on the cards (`[data-hbg]`; one by visibility thresholds, one on the screen's middle line) say when something
 * changed, a 250ms debounce then reads the visible cards' rectangles once and asks the pure picker for the slot's vars. Desktop hover leads
 * the spotlight / grain. Reduced motion: no drift, no fades (it just switches).
 */
export function RiffBg({ variant }: { variant: RiffVariant }) {
  const root = useRef<HTMLDivElement>(null);
  const doc = DOC.includes(variant);

  useEffect(() => {
    const el = root.current;
    const main = el?.closest("main") ?? document.body;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const slots = Array.from(el.querySelectorAll<HTMLElement>(".hbg-slot"));
    let active = -1;
    let current = "";
    const visible = new Set<HTMLElement>();
    const watched = new Set<HTMLElement>();
    let hovered: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cardOf = (c: HTMLElement): RiffCard => {
      const r = c.getBoundingClientRect();
      return { id: c.dataset.hbg ?? "", dominant: c.dataset.hbgC, accent: c.dataset.hbgA, x: r.left, y: r.top, w: r.width, h: r.height };
    };

    function apply() {
      timer = undefined;
      const vp = { w: document.documentElement.clientWidth, h: window.innerHeight, scrollY: window.scrollY };
      const vars = riffVars(variant, [...visible].map(cardOf), vp, hovered ? cardOf(hovered) : null);
      if (doc) {
        // Page-anchored layer: as tall as the page (re-measured, so it also shrinks), so a glow near the end never adds scroll length.
        el!.style.height = "0px";
        el!.style.height = `${document.documentElement.scrollHeight}px`;
      }
      const key = riffKey(vars);
      if (key === current) return;
      current = key;
      if (!vars) {
        active = -1;
      } else {
        active = active === 0 ? 1 : 0;
        slots[active]?.setAttribute("style", css(vars));
      }
      el!.dataset.active = String(active);
    }
    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(apply, ms);
    };

    const onChange = (entries: IntersectionObserverEntry[], track: boolean) => {
      for (const e of entries) {
        if (!track) continue;
        const t = e.target as HTMLElement;
        if (e.isIntersecting) visible.add(t);
        else visible.delete(t);
      }
      schedule(250);
    };
    const io = new IntersectionObserver((e) => onChange(e, true), { threshold: [0, 0.25, 0.5, 0.75, 1] });
    // The screen's middle line: says when a different card / row crosses the middle (spotlight, band).
    const mid = new IntersectionObserver((e) => onChange(e, false), { rootMargin: "-50% 0px -50% 0px" });
    // Cards come and go (endless scroll, filters remount the list): watch what is there, forget what left.
    function scan() {
      main.querySelectorAll<HTMLElement>("[data-hbg]").forEach((c) => {
        if (!watched.has(c)) {
          watched.add(c);
          io.observe(c);
          mid.observe(c);
        }
      });
      for (const c of watched) {
        if (!c.isConnected) {
          watched.delete(c);
          visible.delete(c);
          io.unobserve(c);
          mid.unobserve(c);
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
      const c = (e.target as Element).closest<HTMLElement>("[data-hbg]");
      if (c === hovered) return;
      hovered = c;
      schedule(c ? 350 : 500);
    };
    if (canHover) main.addEventListener("mouseover", over, { passive: true });

    return () => {
      if (timer) clearTimeout(timer);
      if (scanTimer) clearTimeout(scanTimer);
      io.disconnect();
      mid.disconnect();
      mo.disconnect();
      main.removeEventListener("mouseover", over);
    };
  }, [variant, doc]);

  return (
    <div ref={root} aria-hidden data-active="-1" data-v={variant} className={`hbg hbg-riff ${doc ? "hbg-riff-doc" : "hbg-riff-fixed"}`}>
      <div className="hbg-slot" />
      <div className="hbg-slot" />
    </div>
  );
}
