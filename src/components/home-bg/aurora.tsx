"use client";

import { useEffect, useRef, useState } from "react";
import { auroraKey, pickAuroraColors, type AuroraCard } from "@/lib/home-bg";

const vars = (c: string[]) => ({ "--c1": c[0], "--c2": c[1], "--c3": c[2] }) as React.CSSProperties;

/**
 * `?bg=aurora`: a slow, soft wash of three colour blobs taken from the posters on screen. Two stacked "sets" of the same three blobs
 * cross-fade (opacity only, ~1.1s): the hidden set is repainted with the new colours, then the fade flips. A slow transform drift keeps
 * it alive. No per-frame JS: an IntersectionObserver on the cards (`[data-hbg]`, rendered by the cards only when the lab is on) reports
 * visible shares when a card crosses a threshold; a 250ms debounce then picks the colours (`pickAuroraColors`). On desktop, resting the
 * pointer on a card nudges the wash toward that poster. Reduced motion: no drift, no fade (the colours just switch).
 */
export function AuroraBg({ initial: serverColors }: { initial: string[] }) {
  const root = useRef<HTMLDivElement>(null);
  // The first paint's colours, kept for the life of the layer: later server renders (filter changes) must not repaint the visible set.
  const [initial] = useState(serverColors);

  useEffect(() => {
    const el = root.current;
    const main = el?.closest("main") ?? document.body;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const sets = Array.from(el.querySelectorAll<HTMLElement>(".hbg-set"));
    let active = 0;
    let current = auroraKey(initial);
    const ratios = new Map<HTMLElement, number>();
    const watched = new Set<HTMLElement>();
    let hovered: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cardOf = (c: HTMLElement): AuroraCard => ({ id: c.dataset.hbg ?? "", ratio: ratios.get(c) ?? 1, dominant: c.dataset.hbgC, accent: c.dataset.hbgA });

    function apply() {
      timer = undefined;
      const cards = [...ratios.keys()].map(cardOf);
      const colors = pickAuroraColors(cards, { hovered: hovered ? cardOf(hovered) : null });
      const key = auroraKey(colors);
      if (key === current) return;
      current = key;
      const next = 1 - active;
      sets[next]?.setAttribute("style", `--c1:${colors[0]};--c2:${colors[1]};--c3:${colors[2]}`);
      active = next;
      el!.dataset.active = String(next);
    }
    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(apply, ms);
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const t = e.target as HTMLElement;
          if (e.isIntersecting) ratios.set(t, e.intersectionRatio);
          else ratios.delete(t);
        }
        schedule(250);
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    // Cards come and go (endless scroll, filters remount the list): watch what is there, forget what left.
    function scan() {
      main.querySelectorAll<HTMLElement>("[data-hbg]").forEach((c) => {
        if (!watched.has(c)) {
          watched.add(c);
          io.observe(c);
        }
      });
      for (const c of watched) {
        if (!c.isConnected) {
          watched.delete(c);
          ratios.delete(c);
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
      mo.disconnect();
      main.removeEventListener("mouseover", over);
    };
  }, [initial]);

  return (
    <div ref={root} aria-hidden data-active="0" className="hbg hbg-aurora">
      <div className="hbg-set" style={vars(initial)} />
      <div className="hbg-set" style={vars(initial)} />
    </div>
  );
}
