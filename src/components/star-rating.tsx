"use client";

import { useEffect, useRef, useState } from "react";
import { fmtStars } from "@/lib/limits";
import { StarFilled, StarOutline } from "./icons";

const GOLD = "text-[#ffc233]";

/** Display only: five stars, filled to `quarters` / 4 (partial stars are clipped, so 4.25 shows a quarter of the fifth star). */
export function Stars({ quarters, size = 16, className = "" }: { quarters: number; size?: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, (quarters / 20) * 100));
  const row = (Icon: typeof StarOutline) => (
    <span className="flex" style={{ width: size * 5 }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} style={{ width: size, height: size }} className="block shrink-0">
          <Icon className="size-full" />
        </span>
      ))}
    </span>
  );
  return (
    <span aria-hidden className={`relative inline-block shrink-0 ${className}`} style={{ width: size * 5, height: size }}>
      <span className="absolute inset-0 text-fg-3/70">{row(StarOutline)}</span>
      <span className={`absolute inset-y-0 left-0 overflow-hidden ${GOLD}`} style={{ width: `${pct}%` }}>
        {row(StarFilled)}
      </span>
    </span>
  );
}

const clampQ = (q: number) => Math.max(1, Math.min(20, q));

/**
 * Rating input with quarter-star precision. Pointer: the position over the stars is the value (hover previews, click or tap
 * sets it, dragging adjusts; the value is committed on release). Keyboard: ←/→ (or ↑/↓) step 0.25, 1–5 jump to whole stars,
 * Backspace/Delete clear. `value` is in quarters (1..20) or null.
 */
export function StarInput({ value, onChange, size = 30, label = "Your rating", className = "", describedBy }: { value: number | null; onChange: (q: number | null) => void; size?: number; label?: string; className?: string; describedBy?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [draft, setDraft] = useState<number | null>(null); // keyboard changes, committed after a pause
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = useRef(onChange);
  useEffect(() => {
    commit.current = onChange;
  });
  useEffect(() => () => clearTimeout(timer.current), []);

  const at = (clientX: number) => {
    const r = el.current!.getBoundingClientRect();
    return clampQ(Math.ceil(((clientX - r.left) / r.width) * 20));
  };
  const shown = preview ?? draft ?? value ?? 0;

  const keyChange = (q: number | null) => {
    setDraft(q);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      commit.current(q);
      setDraft(null);
    }, 500);
  };

  return (
    <div
      ref={el}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-describedby={describedBy}
      aria-valuemin={0}
      aria-valuemax={5}
      aria-valuenow={(draft ?? value ?? 0) / 4}
      aria-valuetext={(draft ?? value) ? `${fmtStars((draft ?? value)!)} of 5 stars` : "Not rated"}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse" || e.buttons) setPreview(at(e.clientX));
      }}
      onPointerLeave={() => setPreview(null)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setPreview(at(e.clientX));
      }}
      onPointerUp={(e) => {
        const q = at(e.clientX);
        setPreview(null);
        if (q !== value) onChange(q);
      }}
      onPointerCancel={() => setPreview(null)}
      onKeyDown={(e) => {
        const cur = draft ?? value;
        let next: number | null | undefined;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") next = clampQ((cur ?? 0) + 1);
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur && cur > 1 ? cur - 1 : cur;
        else if (/^[1-5]$/.test(e.key)) next = Number(e.key) * 4;
        else if (e.key === "Backspace" || e.key === "Delete") next = null;
        if (next === undefined) return;
        e.preventDefault();
        if (next !== cur) keyChange(next);
      }}
      style={{ width: size * 5, height: size, touchAction: "pan-y" }}
      className={`cursor-pointer rounded-md outline-offset-4 ${className}`}
    >
      <Stars quarters={shown} size={size} />
      <span className="sr-only">{shown ? `${fmtStars(shown)} stars` : "Not rated"}</span>
    </div>
  );
}
