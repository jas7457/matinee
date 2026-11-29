"use client";

import { useId, useState } from "react";
import type { ListVisibility } from "@/lib/list-access";
import { LIST_LIMITS } from "@/lib/list-validation";
import { Check } from "../icons";
import { VISIBILITY_HINT, VISIBILITY_LABEL, VISIBILITY_ORDER, VisibilityIcon } from "./list-ui";

export type ListFormValues = { name: string; description: string; ranked: boolean; visibility: ListVisibility; collaborative: boolean };
export const BLANK_LIST: ListFormValues = { name: "", description: "", ranked: false, visibility: "private", collaborative: false };

const field = "w-full rounded-xl border border-line-2 bg-bg px-3.5 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none";

/** A labelled on/off switch (a real button with role=switch). */
export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center gap-3.5 text-left">
      <i className={`relative h-[26px] w-[44px] shrink-0 rounded-full border transition-colors ${on ? "border-accent bg-accent" : "border-line-3 bg-s2"}`}>
        <b className={`absolute top-[2px] size-[20px] rounded-full bg-white shadow transition-[left] ${on ? "left-[20px]" : "left-[2px]"}`} />
      </i>
      <span className="min-w-0">
        <span className="block text-[15px] font-medium">{label}</span>
        {hint && <span className="block text-[13px] leading-snug text-fg-3">{hint}</span>}
      </span>
    </button>
  );
}

/**
 * Create / edit a list: name, description, ranked, who can see it, and whether people with the link can join. The server validates
 * everything again (this only limits lengths so the counters make sense). `onSubmit` returns an error message, or null when done.
 */
export function ListForm({ initial = BLANK_LIST, submitLabel, onSubmit, onCancel }: { initial?: ListFormValues; submitLabel: string; onSubmit: (v: ListFormValues) => Promise<string | null>; onCancel?: () => void }) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ListFormValues>(k: K, val: ListFormValues[K]) => setV((s) => ({ ...s, [k]: val }));
  return (
    <form
      className="max-w-[560px] space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        const err = await onSubmit({ ...v, name: v.name.trim() });
        if (err) {
          setError(err);
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Name</span>
        <input value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={LIST_LIMITS.name} required autoFocus placeholder="Friday movie night" className={`${field} h-11`} />
      </label>
      <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between text-sm font-medium">
          Description <small className="num font-normal text-fg-3">{v.description.length}/{LIST_LIMITS.description}</small>
        </span>
        <textarea value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={LIST_LIMITS.description} rows={3} placeholder="Optional. Plain text." className={`${field} resize-y py-2.5 leading-snug`} />
      </label>
      <Toggle on={v.ranked} onChange={(x) => set("ranked", x)} label="Ranked" hint="Numbered 1, 2, 3… and you can drag movies to reorder." />
      <VisibilityPicker value={v.visibility} onChange={(x) => set("visibility", x)} />
      <Toggle on={v.collaborative} onChange={(x) => set("collaborative", x)} label="Anyone with the link who’s signed in can add" hint="They join through the share link and can add movies, and edit or remove their own." />
      {error && (
        <p role="alert" className="text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={busy || !v.name.trim()} className="btn btn-primary disabled:opacity-50">
          {busy ? "Saving…" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-[15px] font-medium text-fg-2 hover:text-fg">
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/** "Who can see it": the five ways to share, one row each (icon, name, what it means), most private first. A real radio group. */
export function VisibilityPicker({ value, onChange, hints = VISIBILITY_HINT, disabled = false }: { value: ListVisibility; onChange: (v: ListVisibility) => void; /** What each choice means (a smart list says it differently). */ hints?: Record<ListVisibility, string>; disabled?: boolean }) {
  const labelId = useId();
  return (
    <div>
      <span id={labelId} className="mb-1.5 block text-sm font-medium">
        Who can see it
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="divide-y divide-line border-y border-line">
        {VISIBILITY_ORDER.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={o === value} disabled={disabled} onClick={() => onChange(o)} className="hit press flex min-h-14 w-full items-center gap-3.5 py-2.5 text-left disabled:opacity-60">
            <VisibilityIcon v={o} className="size-[18px]" />
            <span className="min-w-0 flex-1">
              <span className={`block text-[15px] ${o === value ? "font-semibold text-fg" : "font-medium text-fg-2"}`}>{VISIBILITY_LABEL[o]}</span>
              <span className="block text-[13px] leading-snug text-fg-3">{hints[o]}</span>
            </span>
            <Check className={`size-4 shrink-0 text-fg ${o === value ? "" : "invisible"}`} />
          </button>
        ))}
      </div>
    </div>
  );
}
