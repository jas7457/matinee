"use client";

/** A switch: a real button (type="button", so it never submits the settings form around it), announced as a switch. */
export function Switch({ id, on, busy, disabled, label, onChange }: { id: string; on: boolean; busy: boolean; /** Greyed out and not tappable (a switch that can't apply right now), without being "busy". */ disabled?: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy || disabled}
      onClick={() => onChange(!on)}
      className={`hit relative h-6 w-[42px] max-[700px]:h-[30px] max-[700px]:w-[50px] shrink-0 rounded-full border transition-colors ${disabled ? "disabled:opacity-40" : "disabled:opacity-60"} ${on ? "border-accent bg-accent" : "border-line-3 bg-white/[0.08]"}`}
    >
      <i aria-hidden className={`absolute top-1/2 size-[18px] max-[700px]:size-6 -translate-y-1/2 rounded-full shadow-[0_1px_3px_rgb(0_0_0/0.5)] transition-[left,background-color] ${on ? "left-[21px] max-[700px]:left-[22px] bg-on-accent" : "left-[2px] bg-fg-2"}`} />
    </button>
  );
}
