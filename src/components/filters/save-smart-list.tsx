"use client";

import { useState } from "react";
import { SAVE_VIEW, signInHref } from "@/lib/pending-action";
import { SERVICES_MINE, MAX_VIEW_NAME, type ViewScope } from "@/lib/view-params";
import { summarizeView, type SummaryNames } from "@/lib/smart-list";
import type { SavedView } from "@/lib/saved-views";
import { useFilters } from "../filters-provider";
import { Toggle } from "../lists/list-form";
import type { SavedViewsApi } from "../use-saved-views";

const INPUT = "h-11 w-full rounded-[11px] border border-line-2 bg-bg px-3 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none";
const ERROR = "mt-2 text-[13px] leading-snug text-[#ff8a8a]";

/** "Save as smart list" for a signed-out visitor: sign in, come back here and the save form is open. */
export function signInToSaveView() {
  return signInHref(SAVE_VIEW);
}

/** Genre and service names of the page that is open (its options), for the summary line. */
export function usePageNames(): SummaryNames {
  const { options } = useFilters();
  return {
    genreName: (id) => options.genres.find((g) => g.id === id)?.name,
    serviceName: (k) => options.services.find((s) => s.key === k)?.name,
  };
}

/** A name from the summary ("Horror · Under 100 min"), cut at a "·" so it fits; "" when nothing is filtered. */
export function suggestName(summary: string): string {
  if (summary === "Everything") return "";
  if (summary.length <= MAX_VIEW_NAME) return summary;
  const cut = summary.slice(0, MAX_VIEW_NAME);
  const i = cut.lastIndexOf(" · ");
  return (i > 8 ? cut.slice(0, i) : cut).trim();
}

/**
 * The page's filters as params to save. With "My services" on, the services follow Settings (`services=mine`) instead of being pinned
 * to the ones on screen. Offered only when the page shows exactly my saved services (otherwise the services were changed on purpose).
 */
export function useSaveParams(initialMine?: boolean) {
  const f = useFilters();
  const onScreen = [...f.csv("services")].sort().join(",");
  const mineCsv = [...f.savedServices].sort().join(",");
  const canMine = f.compactServices && onScreen === mineCsv;
  const [mine, setMine] = useState(initialMine ?? true);
  const useMine = canMine && mine;
  const params = useMine ? { ...f.params, services: SERVICES_MINE } : f.params;
  return { params, canMine, mine: useMine, setMine };
}

/**
 * Save the list, then pin it when asked. A refused pin (3 per page) doesn't undo the save: `pinError` carries the reason so the form can
 * say it instead of closing as if the list were pinned.
 */
export async function saveAndPin(
  saved: Pick<SavedViewsApi, "save" | "pin">,
  scope: ViewScope,
  name: string,
  params: Record<string, string>,
  replace: boolean,
  pin: boolean,
): Promise<{ ok: true; view: SavedView; pinError?: string } | { ok: false; error: string; code: string; existing?: SavedView }> {
  const r = await saved.save(scope, name, params, replace);
  if (!r.ok) return { ok: false, error: r.error, code: r.code, existing: r.existing };
  if (!pin) return { ok: true, view: r.view };
  const p = await saved.pin(r.view.id, true);
  return p.ok ? { ok: true, view: p.view } : { ok: true, view: r.view, pinError: p.error };
}

/** Name + what is being saved + "Pin to the filter bar". `onSaved` gets the new list. */
export function SaveSmartListForm({ saved, scope, onSaved, onCancel, initialMine, inline = false }: { saved: SavedViewsApi; scope: ViewScope; onSaved: (v: SavedView) => void; onCancel: () => void; initialMine?: boolean; inline?: boolean }) {
  const names = usePageNames();
  const { params, canMine, mine, setMine } = useSaveParams(initialMine);
  const summary = summarizeView(params, scope, names);
  // The name starts from what the list filters, minus the services (those read better as a choice than as a name).
  const suggestion = suggestName(summarizeView({ ...params, services: "" }, scope, names));
  const [name, setName] = useState("");
  const [pin, setPin] = useState(false);
  const [error, setError] = useState<{ text: string; replace?: SavedView } | null>(null);
  // The list was saved but not pinned: the form stays with the reason; "Done" closes it.
  const [unpinned, setUnpinned] = useState<SavedView | null>(null);
  const chips = summary.split(" · ");

  async function submit(replace = false) {
    const r = await saveAndPin(saved, scope, name.trim() || suggestion, params, replace, pin);
    if (!r.ok) {
      setError({ text: r.error, replace: r.code === "duplicate" ? r.existing : undefined });
      return;
    }
    if (r.pinError) {
      // Saved, but pinning was refused (e.g. 3 pinned already): the form stays to say so, and "Done" closes it.
      setUnpinned(r.view);
      setError({ text: `Saved, but it couldn’t be pinned: ${r.pinError}` });
      return;
    }
    onSaved(r.view);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (unpinned) onSaved(unpinned);
        else void submit();
      }}
      className={inline ? "" : "px-[18px] pb-4 pt-1"}
    >
      <label className="mb-1.5 block text-[12.5px] font-semibold tracking-[0.02em] text-fg-3" htmlFor="smart-list-name">
        NAME
      </label>
      <input
        id="smart-list-name"
        autoFocus
        value={name}
        maxLength={MAX_VIEW_NAME + 10}
        placeholder={suggestion || "Name, e.g. Short horror"}
        autoComplete="off"
        readOnly={!!unpinned}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        className={INPUT}
      />
      {error && (
        <p role="alert" className={ERROR}>
          {error.text}{" "}
          {error.replace && (
            <button type="button" disabled={saved.busy} onClick={() => void submit(true)} className="font-medium text-fg underline underline-offset-2 hover:text-fg-2">
              Replace it
            </button>
          )}
        </p>
      )}
      <p className="mb-1.5 mt-4 text-[12.5px] font-semibold tracking-[0.02em] text-fg-3">
        FILTERS <span className="font-normal">(from this page)</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        {summary === "Everything" ? (
          <span className="rounded-full border border-line-2 px-2.5 py-1 text-[12.5px] text-fg-2">Everything</span>
        ) : (
          chips.map((c) => (
            <span key={c} className="rounded-full border border-line-2 bg-white/[0.06] px-2.5 py-1 text-[12.5px] text-fg">
              {c}
            </span>
          ))
        )}
      </div>
      {canMine && (
        <div className="mt-3.5">
          <Toggle on={mine} onChange={setMine} label="Follow my services" hint="Add or remove a service in Settings and this list follows. Off: keep the services on screen." />
        </div>
      )}
      <div className="mt-3.5">
        <Toggle on={pin} onChange={setPin} label="Pin to the filter bar" hint="Opens in one tap, and shows how many are new." />
      </div>
      <div className="mt-4 flex items-center justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-11 rounded-full px-4 text-[15px] font-medium text-fg-2 transition-colors hover:text-fg">
          Cancel
        </button>
        <button type="submit" disabled={saved.busy || (!unpinned && !name.trim() && !suggestion)} className="btn btn-primary disabled:opacity-50">
          {unpinned ? "Done" : "Save smart list"}
        </button>
      </div>
    </form>
  );
}
