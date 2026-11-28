"use client";

import { useEffect, useRef } from "react";

const IMG = "https://image.tmdb.org/t/p";

/**
 * `?bg=lobby`: today's top pick's backdrop at the top of the page, fixed in place. As you scroll past the page head it cross-fades
 * (opacity only) from the SHARP copy (w1280, dimmed toward the navy, masked into it) to a PRE-BLURRED copy (w780, blurred once by CSS)
 * that stays as a faint ambient wash. Scroll-driven CSS animation where supported (compositor only); elsewhere, and with reduced motion,
 * a sentinel + IntersectionObserver flips `data-past` (a short fade, none for reduced motion). Mirrors `.pin` (movie page lab), own CSS (`.hbg-lobby*`).
 */
export function LobbyBg({ backdropPath }: { backdropPath: string }) {
  const root = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    const s = sentinel.current;
    if (!el || !s || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => el.toggleAttribute("data-past", !e.isIntersecting));
    io.observe(s);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div ref={sentinel} aria-hidden className="hbg-sentinel" />
      <div ref={root} aria-hidden className="hbg hbg-lobby">
        <div className="hbg-lobby-sharp">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${IMG}/w1280${backdropPath}`} alt="" decoding="async" fetchPriority="low" />
        </div>
        <div className="hbg-lobby-soft">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${IMG}/w780${backdropPath}`} alt="" decoding="async" fetchPriority="low" />
        </div>
      </div>
    </>
  );
}
