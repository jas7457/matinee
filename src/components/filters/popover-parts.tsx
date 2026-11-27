"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "../icons";

/** Header row of a popover / sheet: title + optional Clear (or Reset). */
export function PopHead({ title, onClear, clearLabel = "Clear" }: { title: string; onClear?: () => void; /** "Reset" where it goes back to my defaults. */ clearLabel?: string }) {
  return (
    <div className="flex flex-none items-center justify-between px-[18px] pb-1.5 pt-4">
      <b className="text-[15px] font-semibold">{title}</b>
      {onClear ? (
        <button type="button" onClick={onClear} className="-mr-2 rounded-lg px-2 py-[3px] text-[13px] text-fg-2 transition-colors hover:bg-s3 hover:text-fg">
          {clearLabel}
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

export function PopBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-[18px] pb-[18px] pt-2 [scrollbar-color:var(--s3)_transparent] [scrollbar-width:thin] max-[700px]:pb-3 ${className}`}>{children}</div>;
}

/** Checkbox row (genres, languages, how you watch). */
export function CheckRow({ on, onClick, label, count, tag, hint }: { on: boolean; onClick: () => void; label: string; count?: number; tag?: string; hint?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onClick} className="flex items-center gap-[11px] rounded-[11px] px-2.5 py-2 text-left text-[15px] transition-colors hover:bg-s3">
      <i
        className={`grid size-[19px] shrink-0 place-items-center rounded-md border-[1.5px] not-italic shadow-[inset_0_1px_2px_rgb(0_0_0/0.4)] transition-colors ${on ? "border-accent bg-accent text-on-accent" : "border-line-3 text-transparent"}`}
      >
        <Check className="size-3" />
      </i>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint && <span className="block text-xs text-fg-3">{hint}</span>}
      </span>
      {tag && <em className="shrink-0 rounded-md border border-line-2 px-1.5 py-1 text-xs font-medium not-italic leading-none text-fg-3">{tag}</em>}
      {count !== undefined && <small className="num text-[13px] text-fg-3">{count}</small>}
    </button>
  );
}

/** Segmented control (review-count minimums). `inline`: only as wide as its labels, for words (the Now / Coming soon switch in page titles). */
export function Segmented<T extends string | number>({ label, options, value, onChange, inline = false }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; inline?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={`rounded-xl border border-line bg-bg p-[3px] shadow-[inset_0_1px_3px_rgb(0_0_0/0.45)] ${inline ? "inline-flex" : "flex"}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`hit press h-[30px] rounded-[9px] text-[13px] font-medium max-[700px]:h-8 max-[700px]:text-[14px] transition-colors ${inline ? "whitespace-nowrap px-3.5" : "num flex-1"} ${o.value === value ? "bg-s3 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.55),0_0_0_1px_var(--line-2)]" : "text-fg-2 hover:text-fg"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Minimum-score slider. Dragging updates instantly; the filter is applied once you pause
 * (every pixel of a drag would otherwise re-run the query).
 */
export function MinSlider({ label, icon, value, max, step, format, onCommit }: { label: string; icon: ReactNode; value: number; max: number; step: number; format: (v: number) => string; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = useRef(onCommit);
  useEffect(() => {
    commit.current = onCommit;
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = draft ?? value;
  return (
    <div className="pt-2.5 [&+&]:mt-1.5 [&+&]:border-t [&+&]:border-line">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="inline-flex items-center gap-[9px] text-sm font-medium [&_svg]:size-5">{icon}{label}</span>
        <output className={`min-w-[54px] rounded-lg border px-[9px] py-[3px] text-center num text-sm font-semibold ${shown ? "border-accent/55 bg-accent/15" : "border-line bg-bg"}`}>{shown ? format(shown) : "Any"}</output>
      </div>
      <input
        type="range"
        className="range"
        min={0}
        max={max}
        step={step}
        value={shown}
        aria-label={`Minimum ${label}`}
        style={{ "--p": `${(shown / max) * 100}%` } as React.CSSProperties}
        onChange={(e) => {
          const v = Number(e.target.value);
          setDraft(v);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            commit.current(v);
            setDraft(null);
          }, 250);
        }}
      />
    </div>
  );
}
