"use client";

import { useState } from "react";
import { setHomeSectionsAction } from "@/app/sections-actions";
import { ALL_ON, changedKeys, revertKeys, SECTION_KEYS, SECTIONS, STORED_KEYS, type SectionPrefs, type StoredKey } from "@/lib/home-sections";
import { Section } from "./settings-section";
import { Switch } from "./switch";

/**
 * Settings → Home sections (backlog #2): the "For you" carousel above the lists on At home, In theaters and TV, and one switch per section in it.
 * Each switch saves as you flip it (like Notifications); the server action returns the saved state, a failure puts the switch back.
 */
export function HomeSectionsSettings({ initial }: { initial: SectionPrefs }) {
  const [prefs, setPrefs] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (next: SectionPrefs, id: string) => {
    if (busy) return;
    const before = prefs;
    const changed = changedKeys(before, next);
    setError(null);
    setBusy(id);
    setPrefs(next);
    const keys: StoredKey[] = STORED_KEYS.filter((k) => next[k]);
    const r = await setHomeSectionsAction({ keys }).catch(() => null);
    setBusy(null);
    if (r?.ok) return;
    setPrefs((p) => revertKeys(p, before, changed)); // only what this save changed
    setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
  };

  const isDefault = STORED_KEYS.every((k) => prefs[k] === ALL_ON[k]);
  return (
    <Section id="home-sections" title="Home sections" hint="Optional picks above the list on At home, In theaters and TV. Each switch saves as you flip it.">
      <div className="max-w-[640px]">
        <ul className="divide-y divide-line border-y border-line">
          <li className="flex items-center gap-4 py-3">
            <label htmlFor="sections-carousel" className="min-w-0 flex-1 cursor-pointer">
              <span className="block text-[15px] font-medium leading-snug">“For you” row</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">One row of posters above the list, with a tab for each section below. Never shown on Coming soon.</span>
            </label>
            <Switch id="sections-carousel" on={prefs.carousel} busy={busy !== null} label="“For you” row" onChange={(v) => void save({ ...prefs, carousel: v }, "carousel")} />
          </li>
          {SECTION_KEYS.map((k) => (
            <li key={k} className="flex items-center gap-4 py-3">
              <label htmlFor={`sections-${k}`} className="min-w-0 flex-1 cursor-pointer">
                <span className="block text-[15px] font-medium leading-snug">{SECTIONS[k].label}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">{SECTIONS[k].hint}</span>
              </label>
              <Switch id={`sections-${k}`} on={prefs[k]} busy={busy !== null} disabled={!prefs.carousel} label={SECTIONS[k].label} onChange={(v) => void save({ ...prefs, [k]: v }, k)} />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[13px] leading-snug text-fg-3">
          The row follows the page you’re on (movies or TV, at home or in theaters) and its filters, and never includes titles you marked Not interested. A section with fewer than three titles to show stays out of the row.
        </p>
        {error && (
          <p role="alert" className="mt-3 text-[13px] text-accent-hi">
            {error}
          </p>
        )}
        <button type="button" disabled={isDefault || busy !== null} onClick={() => void save({ ...ALL_ON }, "reset")} className="btn btn-text mt-3 !px-0 text-[13px] disabled:opacity-50">
          Reset to defaults
        </button>
      </div>
    </Section>
  );
}
