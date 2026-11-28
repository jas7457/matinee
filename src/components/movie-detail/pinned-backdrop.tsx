"use client";

import { useEffect, useRef } from "react";
import { BACKDROP_VARIANTS, type BackdropVariant } from "@/lib/backdrop-lab";

const IMG = "https://image.tmdb.org/t/p";

/**
 * DESIGN LAB (`?backdrop=soft|medium|strong`, off by default; `morph` is below): the hero backdrop pinned behind the whole page. A `position: fixed` layer
 * (iOS Safari ignores `background-attachment: fixed`), sized to the large viewport and the safe areas. Hidden at the top, where the
 * hero looks like today; it fades in to `strength` as the hero scrolls away. The layer holds a small w780 backdrop blurred ONCE
 * with CSS (`filter` on the image, `opacity` on the composited layer), so scrolling only changes the layer's opacity: nothing is
 * re-rasterized. The fade is a CSS scroll-driven animation where supported (compositor only); elsewhere, and with reduced motion,
 * a sentinel + IntersectionObserver flips `data-past` (a short CSS transition, none for reduced motion). See `.pin` in globals.css.
 */
export function PinnedBackdrop({ backdropPath, variant }: { backdropPath: string | null; variant: BackdropVariant }) {
  if (variant === "morph") return <MorphBackdrop backdropPath={backdropPath} variant={variant} />;
  return <FadeInBackdrop backdropPath={backdropPath} variant={variant} />;
}

function FadeInBackdrop({ backdropPath, variant }: { backdropPath: string | null; variant: BackdropVariant }) {
  const layer = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = layer.current;
    const s = sentinel.current;
    if (!el || !s || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => el.toggleAttribute("data-past", !e.isIntersecting));
    io.observe(s);
    return () => io.disconnect();
  }, []);

  if (!backdropPath) return null;
  const v = BACKDROP_VARIANTS[variant];
  return (
    <>
      <div ref={sentinel} aria-hidden className="pin-sentinel" />
      <div ref={layer} aria-hidden data-pin={variant} className="pin" style={{ "--pin-strength": v.strength, "--pin-blur": `${v.blur}px`, "--pin-bright": v.bright, "--pin-tint": v.tint } as React.CSSProperties}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${IMG}/w780${backdropPath}`} alt="" decoding="async" fetchPriority="low" />
      </div>
    </>
  );
}

/**
 * DESIGN LAB (`?backdrop=morph`): the hero's own backdrop never scrolls. It is `position: fixed` from the start, framed exactly like the
 * hero (viewport width x hero height, same crop), and turns into the soft ambient background as the hero scrolls away: progress 0 → 1
 * over the hero's height, then it stays. `DetailLayout` leaves its own hero artwork out when this is on, so there is one image.
 *
 * Performance: nothing is blurred per frame. A pre-blurred copy (blur applied once, a static layer) sits under the sharp copy; scrolling
 * only changes the opacity of three layers: the sharp copy fades out, the blurred copy comes in, and the whole thing dims to `strength`
 * (the page behind it is the navy and the poster wash). Both copies use the same URL, so the image is downloaded once.
 *
 * Progress is a CSS scroll-driven animation where supported (compositor only, no JS). Elsewhere (iOS < 18, older browsers) a rAF-throttled
 * scroll listener writes one CSS variable, `--p`; with reduced motion `--p` only jumps 0 → 1 once the hero is scrolled past.
 * See `.morph` in globals.css.
 */
function MorphBackdrop({ backdropPath, variant }: { backdropPath: string | null; variant: BackdropVariant }) {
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
      let hero = parseFloat(getComputedStyle(el).getPropertyValue("--pin-hero")) || 360;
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
        hero = parseFloat(getComputedStyle(el).getPropertyValue("--pin-hero")) || 360;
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
  const v = BACKDROP_VARIANTS[variant];
  const src = `${IMG}/w1280${backdropPath}`;
  return (
    <div ref={root} aria-hidden data-pin={variant} className="morph" style={{ "--pin-strength": v.strength, "--pin-blur": `${v.blur}px`, "--pin-bright": v.bright, "--pin-tint": v.tint } as React.CSSProperties}>
      {/* The ambient copy: blurred once, darkened toward the navy with the poster's shadow tone in it (see `.morph-soft`). */}
      <div className="morph-soft">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" decoding="async" />
      </div>
      {/* The hero as it is today: same crop, bottom fade and left / top shading. */}
      <div className="morph-sharp">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" decoding="async" fetchPriority="high" />
        <div
          className="morph-shade"
          style={{
            background: [
              "linear-gradient(180deg, color-mix(in srgb, var(--shadow-tone) 50%, transparent) 0, transparent 140px)",
              "linear-gradient(90deg, color-mix(in srgb, var(--shadow-tone) 90%, transparent) 0%, color-mix(in srgb, var(--shadow-tone) 58%, transparent) 40%, color-mix(in srgb, var(--shadow-tone) 6%, transparent) 78%)",
            ].join(","),
          }}
        />
      </div>
    </div>
  );
}
