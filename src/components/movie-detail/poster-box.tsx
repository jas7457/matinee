"use client";

import { useEffect, useRef } from "react";

const IMG = "https://image.tmdb.org/t/p";
const SLICES = 20; // thickness of the box, 1px each

/**
 * The poster as box art: a tilted, thick slab with a poster-colored blurred drop shadow.
 * On desktop it turns toward the pointer (and the shadow slides the other way); on touch devices or with
 * `prefers-reduced-motion` it stays at its resting angle.
 */
export function PosterBox({ title, posterPath, color }: { title: string; posterPath: string | null; color: string | null }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    const stage = el?.closest<HTMLElement>("[data-stage]");
    if (!el || !stage) return;
    if (!matchMedia("(hover: hover) and (min-width: 701px) and (prefers-reduced-motion: no-preference)").matches) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 600));
      const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 500));
      el.classList.add("live");
      el.style.setProperty("--ry", `${(-14 + dx * 8).toFixed(2)}deg`);
      el.style.setProperty("--rx", `${(2.5 - dy * 7).toFixed(2)}deg`);
      el.style.setProperty("--sx", `${(dx * 16).toFixed(1)}px`);
      el.style.setProperty("--sy", `${(dy * 10).toFixed(1)}px`);
      el.style.setProperty("--mx", `${(50 + dx * 40).toFixed(0)}%`);
      el.style.setProperty("--my", `${(30 + dy * 30).toFixed(0)}%`);
    };
    const leave = () => {
      el.classList.remove("live");
      for (const v of ["--ry", "--rx", "--sx", "--sy", "--mx", "--my"]) el.style.removeProperty(v);
    };
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerleave", leave);
    return () => {
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", leave);
    };
  }, []);

  const src = posterPath ? `${IMG}/w500${posterPath}` : null;
  return (
    <div ref={box} className="pbox w-full" style={{ "--tone": color ?? "#8f9bb3" } as React.CSSProperties}>
      <div aria-hidden className="pbox-glow" />
      {src && <div aria-hidden className="pbox-shadow" style={{ backgroundImage: `url(${src})` }} />}
      <div className="box3d">
        {Array.from({ length: SLICES }, (_, i) => (
          <div key={i} aria-hidden className="box3d-slice" style={{ transform: `translateZ(${-(i + 1)}px)`, filter: `brightness(${0.55 + (i / SLICES) * 0.3})` }} />
        ))}
        <div className="box3d-face">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} srcSet={`${IMG}/w342${posterPath} 342w, ${src} 500w`} sizes="300px" alt={`${title} poster`} className="size-full object-cover" />
          ) : (
            <div className="grid size-full place-items-center bg-s2 p-4 text-center font-serif text-3xl text-fg-2">{title}</div>
          )}
        </div>
      </div>
    </div>
  );
}
