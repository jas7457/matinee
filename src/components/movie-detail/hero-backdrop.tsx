"use client";

import { useEffect, useRef } from "react";
import { HERO_BACKDROP } from "@/lib/hero-backdrop";
import { PosterWash } from "./poster-wash";

const IMG = "https://image.tmdb.org/t/p";

/**
 * The hero backdrop of movie and TV pages. The hero's own image never scrolls: it is `position: fixed` from the start, framed exactly
 * like the hero (viewport width x hero height, same crop), and softens into the ambient page background as the hero scrolls away:
 * progress 0 → 1 over the hero's height, then it stays. `DetailLayout` leaves its own hero artwork out when a backdrop exists, so there
 * is one image. A title without a backdrop keeps the plain gradient hero (this renders nothing).
 *
 * Everything that is layered under or over the artwork lives in this same fixed layer, so it never moves against the image (iOS's top
 * rubber band moves the page, not fixed layers): the hero's bottom / side shading is inside `.hero-bd-sharp`, and the page-wide poster wash
 * (`PosterWash fixed`, `.hero-wash`) is a fixed sibling under it that is moved up by the scroll amount (a scroll-driven animation, never
 * negative), which is the same thing as scrolling with the page, except at negative offsets. Browsers without scroll-driven animations
 * (`@supports not`, see globals.css) have it `absolute` in the article instead: it scrolls with the page, no JS. The header's dark top
 * scrim (`.site-scrim`) is `position: fixed` at every width for the same reason (a child of the header, it would ride the bounce; on desktop it slides up with the scroll via a scroll timeline).
 *
 * Performance: nothing is blurred per frame. A pre-blurred copy (blur applied once, a static layer) sits under the sharp copy; scrolling
 * only changes the opacity of three layers: the sharp copy fades out, the blurred copy comes in, and the whole thing dims to `strength`
 * (the page behind it is the navy and the poster wash). Both copies use the same URL, so the image is downloaded once.
 *
 * Progress is a CSS scroll-driven animation where supported (compositor only, no JS). Elsewhere (iOS < 18, older browsers) a rAF-throttled
 * scroll listener writes one CSS variable, `--p`; with reduced motion `--p` only jumps 0 → 1 once the hero is scrolled past.
 * See `.hero-bd` in globals.css.
 */
export function HeroBackdrop({ backdropPath, posterPath = null }: { backdropPath: string | null; posterPath?: string | null }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timeline = typeof CSS !== "undefined" && CSS.supports("animation-timeline: scroll()");
    let stop = () => {};
    const start = () => {
      stop();
      // Scroll-driven animation: the browser does everything.
      if (timeline && !motion.matches) return;
      let hero = parseFloat(getComputedStyle(el).getPropertyValue("--hero-h")) || 360;
      let frame = 0;
      let last = -1;
      const apply = () => {
        frame = 0;
        const t = Math.min(1, Math.max(0, window.scrollY / hero));
        const p = motion.matches ? (t >= 1 ? 1 : 0) : t;
        if (p === last) return;
        last = p;
        el.style.setProperty("--p", String(p));
      };
      const onScroll = () => {
        if (!frame) frame = requestAnimationFrame(apply);
      };
      const onResize = () => {
        hero = parseFloat(getComputedStyle(el).getPropertyValue("--hero-h")) || 360;
        onScroll();
      };
      apply();
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onResize);
      stop = () => {
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onResize);
        if (frame) cancelAnimationFrame(frame);
        el.style.removeProperty("--p");
      };
    };
    start();
    motion.addEventListener("change", start);
    return () => {
      motion.removeEventListener("change", start);
      stop();
    };
  }, []);

  if (!backdropPath) return null;
  const v = HERO_BACKDROP;
  const src = `${IMG}/w1280${backdropPath}`;
  return (
    <>
      {/* The poster wash under the artwork: in this fixed layer so it and the image never move against each other. */}
      <PosterWash fixed posterPath={posterPath} />
      <div ref={root} aria-hidden className="hero-bd" style={{ "--bd-strength": v.strength, "--bd-blur": `${v.blur}px`, "--bd-bright": v.bright, "--bd-tint": v.tint } as React.CSSProperties}>
        {/* The ambient copy: blurred once, darkened toward the navy with the poster's shadow tone in it (see `.hero-bd-soft`). */}
        <div className="hero-bd-soft">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" decoding="async" />
        </div>
        {/* The middle step: the hero's own crop, blurred (see `.hero-bd-band`). */}
        <div className="hero-bd-band">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" decoding="async" />
        </div>
        {/* The hero as it is today: same crop, bottom fade and left / top shading. */}
        <div className="hero-bd-sharp">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" decoding="async" fetchPriority="high" />
          <div
            className="hero-bd-shade"
            style={{
              background: [
                "linear-gradient(180deg, color-mix(in srgb, var(--shadow-tone) 50%, transparent) 0, transparent 140px)",
                "linear-gradient(90deg, color-mix(in srgb, var(--shadow-tone) 90%, transparent) 0%, color-mix(in srgb, var(--shadow-tone) 58%, transparent) 40%, color-mix(in srgb, var(--shadow-tone) 6%, transparent) 78%)",
              ].join(","),
            }}
          />
        </div>
      </div>
    </>
  );
}
