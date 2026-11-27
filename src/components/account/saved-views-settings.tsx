"use client";

import { useState } from "react";
import type { Scope } from "@/lib/movie-filters";
import type { SavedView } from "@/lib/saved-views";
import { MAX_VIEW_NAME } from "@/lib/view-params";
import { ChevronDown } from "../icons";
import { useSavedViews } from "../use-saved-views";
import { Section } from "./settings-section";

const PAGES: { scope: Scope; label: string }[] = [
  { scope: "home", label: "At Home" },
  { scope: "theaters", label: "In Theaters" },
];
const ICON_BTN = "grid size-9 place-items-center rounded-lg text-fg-3 transition-colors hover:bg-white/[0.08] hover:text-fg disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-fg-3";
const LINK = "hit press h-9 rounded-lg px-2.5 text-sm text-fg-2 transition-colors hover:bg-white/[0.08] hover:text-fg disabled:opacity-50";

/**
 * Settings → Saved views: the filter combinations saved from the Views button on each page, with rename, delete and reorder.
 * Self-contained (it sits inside the settings <form>, so: no nested forms, only type="button" buttons, its own server actions).
 */
export function SavedViewsSettings({ initial }: { initial: SavedView[] }) {
  const saved = useSavedViews(initial);
  const [rename, setRename] = useState<{ id: string; draft: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [message, setMessage] = useState<{ id: string; text: string } | null>(null);

  async function doRename(v: SavedView, draft: string) {
    const r = await saved.rename(v.id, draft);
    if (r.ok) {
      setRename(null);
      setMessage(null);
    } else setMessage({ id: v.id, text: r.error });
  }

  return (
    <Section id="saved-views" title="Saved views" hint="Filter combinations you saved with the Views button above the movies. Click one there to bring its filters back.">
      {saved.views.length === 0 ? (
        <p className="text-sm text-fg-3">Nothing saved yet. Set your filters on At Home or In Theaters, then choose Views → Save current filters as a view.</p>
      ) : (
        <div className="grid gap-6">
          {PAGES.map(({ scope, label }) => {
            const views = saved.views.filter((v) => v.scope === scope);
            if (!views.length) return null;
            return (
              <div key={scope}>
                <h3 className="mb-1 text-[13px] font-medium text-fg-3">{label}</h3>
                <ul className="divide-y divide-line border-y border-line">
                  {views.map((v, i) => {
                    const editing = rename?.id === v.id;
                    const msg = message?.id === v.id ? message.text : null;
                    return (
                      <li key={v.id} className="py-1.5">
                        <div className="flex items-center gap-1">
                          {editing ? (
                            <input
                              autoFocus
                              value={rename.draft}
                              maxLength={MAX_VIEW_NAME + 10}
                              aria-label={`Rename ${v.name}`}
                              onChange={(e) => {
                                setRename({ id: v.id, draft: e.target.value });
                                setMessage(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault(); // inside the settings form: Enter must not submit it
                                  void doRename(v, rename.draft);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setRename(null);
                                  setMessage(null);
                                }
                              }}
                              className="h-10 min-w-0 flex-1 rounded-[11px] border border-line-2 bg-bg px-3 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
                            />
                          ) : (
                            <span className="min-w-0 flex-1 truncate py-2 text-[15px]">{v.name}</span>
                          )}
                          {editing ? (
                            <>
                              <button type="button" className={LINK} disabled={saved.busy} onClick={() => void doRename(v, rename.draft)}>
                                Save
                              </button>
                              <button type="button" className={LINK} onClick={() => { setRename(null); setMessage(null); }}>
                                Cancel
                              </button>
                            </>
                          ) : confirm === v.id ? (
                            <>
                              <span className="px-1 text-sm text-fg-2">Delete?</span>
                              <button
                                type="button"
                                className={`${LINK} hover:text-[#ff8a8a]`}
                                disabled={saved.busy}
                                onClick={async () => {
                                  const r = await saved.remove(v.id);
                                  setConfirm(null);
                                  setMessage(r.ok ? null : { id: v.id, text: r.error });
                                }}
                              >
                                Yes, delete
                              </button>
                              <button type="button" className={LINK} onClick={() => setConfirm(null)}>
                                Keep
                              </button>
                            </>
                          ) : (
                            <>
                              <button type="button" className={ICON_BTN} aria-label={`Move ${v.name} up`} disabled={i === 0 || saved.busy} onClick={async () => { const r = await saved.move(v.id, "up"); if (!r.ok) setMessage({ id: v.id, text: r.error }); }}>
                                <ChevronDown className="size-4 rotate-180" />
                              </button>
                              <button type="button" className={ICON_BTN} aria-label={`Move ${v.name} down`} disabled={i === views.length - 1 || saved.busy} onClick={async () => { const r = await saved.move(v.id, "down"); if (!r.ok) setMessage({ id: v.id, text: r.error }); }}>
                                <ChevronDown className="size-4" />
                              </button>
                              <button type="button" className={LINK} onClick={() => { setRename({ id: v.id, draft: v.name }); setMessage(null); }}>
                                Rename
                              </button>
                              <button type="button" className={`${LINK} hover:text-[#ff8a8a]`} onClick={() => setConfirm(v.id)}>
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                        {msg && <p role="alert" className="pb-1 text-[13px] text-[#ff8a8a]">{msg}</p>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}
