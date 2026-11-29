"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { viewStatsAction } from "@/app/view-actions";
import { SAVE_VIEW, signInHref } from "@/lib/pending-action";
import type { SavedView } from "@/lib/saved-views";
import type { ViewStat } from "@/lib/smart-list-data";
import { SCOPE_LABEL, smartListHref, summarizeView } from "@/lib/smart-list";
import { matchesView, MAX_VIEWS_PER_SCOPE } from "@/lib/view-params";
import { Check, Pin, Plus } from "../icons";
import { useFilters } from "../filters-provider";
import type { SavedViewsApi } from "../use-saved-views";
import { SaveSmartListForm, usePageNames } from "./save-smart-list";

/** "Save current filters as a smart list…" for a signed-out visitor: sign in, come back here and the save form is open. */
export function signInToSaveView() {
  return signInHref(SAVE_VIEW);
}

/**
 * The Smart lists popover / sheet: a quick switcher. This page's lists first, then the ones on other pages; each row says what the list
 * filters, how many titles match and how many are new, and opens the list's page. The one that matches the page right now has a check.
 * "Save these filters as a smart list…" opens the save form; managing (rename, pin, reorder, delete) lives in Library.
 */
export function ViewsPop({ saved, startSaving, onPick, onSaved }: { saved: SavedViewsApi; startSaving: boolean; onPick: () => void; onSaved: (v: SavedView) => void }) {
  const f = useFilters();
  const router = useRouter();
  const names = usePageNames();
  const [saving, setSaving] = useState(startSaving);
  const [stats, setStats] = useState<Record<string, ViewStat>>({});
  const views = saved.views;
  const here = views.filter((v) => v.scope === f.viewScope);
  const other = views.filter((v) => v.scope !== f.viewScope);
  const ids = views.map((v) => v.id).join(",");
  const mineCsv = [...f.savedServices].sort().join(",");

  // The counts load when the menu opens (one cached-free count per list, a few at a time on the server).
  useEffect(() => {
    if (!f.signedIn || !ids) return;
    let live = true;
    void viewStatsAction({ ids: ids.split(",") }).then((r) => {
      if (live && r.ok) setStats(r.stats);
    });
    return () => {
      live = false;
    };
  }, [f.signedIn, ids]);

  const full = here.length >= MAX_VIEWS_PER_SCOPE;
  const summary = (v: SavedView) => f.viewSummaries[v.id] ?? summarizeView(v.params, v.scope, names);

  const row = (v: SavedView, showScope: boolean) => {
    const st = stats[v.id];
    const on = v.scope === f.viewScope && matchesView(f.params, v.params, v.scope, mineCsv);
    return (
      <li key={v.id}>
        <Link
          href={smartListHref(v.id)}
          onClick={onPick}
          aria-current={on ? "page" : undefined}
          className={`flex items-center gap-2.5 rounded-[11px] py-2.5 pl-2.5 pr-3 text-left transition-colors hover:bg-s3 ${on ? "bg-s3" : ""}`}
        >
          <span className="grid size-4 shrink-0 place-items-center text-fg">{on && <Check className="size-3.5" />}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-[15px] font-medium">
              <span className="truncate">{v.name}</span>
              {v.pinned && <span title="Pinned" className="shrink-0 text-fg-3"><Pin className="size-3" /></span>}
              {showScope && <em className="shrink-0 rounded-md border border-line-2 px-1.5 py-1 text-[11px] font-medium not-italic leading-none text-fg-3">{SCOPE_LABEL[v.scope]}</em>}
              {v.params.when === "soon" && <em className="shrink-0 rounded-md border border-line-2 px-1.5 py-1 text-[11px] font-medium not-italic leading-none text-fg-3">Coming soon</em>}
            </span>
            <span className="mt-0.5 block truncate text-[12.5px] text-fg-3">{summary(v)}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2 text-[13px] text-fg-3">
            {st?.fresh ? <span className="num rounded-full bg-accent-2/[0.16] px-2 py-[3px] text-[11.5px] font-bold leading-none text-accent-2">{st.fresh} new</span> : null}
            <span className="num min-w-[2ch] text-right">{st ? st.n : ""}</span>
          </span>
        </Link>
      </li>
    );
  };

  if (saving && f.signedIn) {
    return (
      <>
        <div className="flex flex-none items-center justify-between px-[18px] pb-2 pt-4">
          <b className="text-[17px] font-semibold">New smart list</b>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <SaveSmartListForm
            saved={saved}
            scope={f.viewScope}
            onCancel={() => setSaving(false)}
            onSaved={(v) => {
              setSaving(false);
              onSaved(v);
            }}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-none items-center justify-between px-[18px] pb-1.5 pt-4">
        <b className="text-[15px] font-semibold">Smart lists</b>
        {f.signedIn && (
          <Link href="/library#smart-lists" onClick={onPick} className="-mr-2 rounded-lg px-2 py-[3px] text-[13px] text-fg-2 transition-colors hover:bg-s3 hover:text-fg">
            Manage in Library ›
          </Link>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-2 pt-1 [scrollbar-color:var(--s3)_transparent] [scrollbar-width:thin]">
        {!f.signedIn ? (
          <p className="px-2 pb-1 text-[13px] leading-snug text-fg-3">Sign in to make smart lists: a name for the filters you have set now, one tap to bring them back, with a count of what&rsquo;s new.</p>
        ) : views.length === 0 ? (
          <p className="px-2 pb-1 text-[13px] leading-snug text-fg-3">Smart lists remember a set of filters and tell you what&rsquo;s new. Set the filters you like, then save them here.</p>
        ) : (
          <>
            {here.length > 0 && <ul className="grid gap-0.5">{here.map((v) => row(v, false))}</ul>}
            {other.length > 0 && (
              <>
                <p className="px-2.5 pb-1 pt-3 text-[12px] font-semibold tracking-[0.02em] text-fg-3">ON OTHER PAGES</p>
                <ul className="grid gap-0.5">{other.map((v) => row(v, true))}</ul>
              </>
            )}
          </>
        )}
      </div>
      <div className="flex-none border-t border-line px-2.5 py-1.5">
        <button
          type="button"
          disabled={f.signedIn && full}
          onClick={() => (f.signedIn ? setSaving(true) : router.push(signInToSaveView()))}
          className="flex w-full items-center gap-2.5 rounded-[11px] px-2.5 py-2.5 text-left text-[15px] text-fg transition-colors hover:bg-s3 disabled:opacity-50 disabled:hover:bg-transparent"
        >
          <Plus className="size-4" />
          Save these filters as a smart list…
        </button>
        {f.signedIn && full && <p className="px-2.5 pb-1 text-[13px] text-fg-3">You have {MAX_VIEWS_PER_SCOPE} smart lists here, the most this page keeps. Delete one in Library to save another.</p>}
      </div>
    </>
  );
}
