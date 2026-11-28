"use client";

import { useEffect, useRef } from "react";
import { BACKDROP_VARIANTS, type BackdropVariant } from "@/lib/backdrop-lab";

const IMG = "https://image.tmdb.org/t/p";

/**
 * DESIGN LAB (`?backdrop=soft|medium|strong`, off by default): the hero backdrop pinned behind the whole page. A `position: fixed` layer
 * (iOS Safari ignores `background-attachment: fixed`), sized to the large viewport and the safe areas. Hidden at the top, where the
 * hero looks like today; it fades in to `strength` as the hero scrolls away. The layer holds a small w780 backdrop blurred ONCE
 * with CSS (`filter` on the image, `opacity` on the composited layer), so scrolling only changes the layer's opacity: nothing is
 * re-rasterized. The fade is a CSS scroll-driven animation where supported (compositor only); elsewhere, and with reduced motion,
 * a sentinel + IntersectionObserver flips `data-past` (a short CSS transition, none for reduced motion). See `.pin` in globals.css.
 */
export function PinnedBackdrop({ backdropPath, variant }: { backdropPath: string | null; variant: BackdropVariant }) {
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
