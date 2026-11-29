"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { SavedView } from "@/lib/saved-views";
import { SCOPE_LABEL, smartListHref } from "@/lib/smart-list";
import { MAX_VIEW_NAME } from "@/lib/view-params";
import { Pin } from "../icons";
import { VISIBILITY_LABEL, VisibilityIcon } from "../lists/list-ui";
import { ListCover } from "../lists/list-ui";
import { SmartListMenu } from "../smart-list/smart-list-menu";
import { useSavedViews } from "../use-saved-views";

export type SmartListRow = { view: SavedView; summary: string; n: number | null; fresh: number | null; posters: (string | null)[] };

/** The rows of Library → Smart lists. Everything about a list is managed from its "…" (rename, pin, move, delete). */
export function SmartListRows({ rows }: { rows: SmartListRow[] }) {
  const router = useRouter();
  // A stable array: `useSavedViews` resets its list whenever it is handed a new one.
  const initial = useMemo(() => rows.map((r) => r.view), [rows]);
  const saved = useSavedViews(initial);
  const [rename, setRename] = useState<{ id: string; draft: string } | null>(null);
  const [message, setMessage] = useState<{ id: string; text: string } | null>(null);
  const info = new Map(rows.map((r) => [r.view.id, r]));
  const views = saved.views.filter((v) => info.has(v.id));

  async function doRename(v: SavedView, draft: string) {
    const r = await saved.rename(v.id, draft);
    if (r.ok) {
      setRename(null);
      setMessage(null);
      router.refresh();
    } else setMessage({ id: v.id, text: r.error });
  }
  async function move(v: SavedView, direction: "up" | "down") {
    const r = await saved.move(v.id, direction);
    if (!r.ok) setMessage({ id: v.id, text: r.error });
    else router.refresh();
  }

  return (
    <ul className="max-w-[820px] divide-y divide-line border-y border-line">
      {views.map((v) => {
        const r = info.get(v.id)!;
        const sameScope = views.filter((x) => x.scope === v.scope);
        const at = sameScope.findIndex((x) => x.id === v.id);
        const editing = rename?.id === v.id;
        const msg = message?.id === v.id ? message.text : null;
        return (
          <li key={v.id} className="py-3">
            <div className="flex items-center gap-3.5">
              <Link href={smartListHref(v.id)} tabIndex={-1} aria-hidden className="hidden w-[60px] shrink-0 overflow-hidden rounded-[10px] border border-line-2 min-[560px]:block">
                <ListCover posters={r.posters} name={v.name} />
              </Link>
              <div className="min-w-0 flex-1">
                {editing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void doRename(v, rename.draft);
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      autoFocus
                      value={rename.draft}
                      maxLength={MAX_VIEW_NAME + 10}
                      aria-label={`Rename ${v.name}`}
                      onChange={(e) => setRename({ id: v.id, draft: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setRename(null);
                      }}
                      className="h-10 min-w-0 flex-1 rounded-[11px] border border-line-2 bg-bg px-3 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
                    />
                    <button type="submit" disabled={saved.busy} className="btn btn-primary h-10 px-4 text-sm disabled:opacity-60">
                      Save
                    </button>
                  </form>
                ) : (
                  <Link href={smartListHref(v.id)} className="group block">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[16px] font-semibold leading-tight group-hover:underline group-hover:underline-offset-2">
                      <span className="truncate">{v.name}</span>
                      {v.pinned && (
                        <span title="Pinned to the filter bar" className="text-fg-3">
                          <Pin className="size-3.5" />
                        </span>
                      )}
                      {v.visibility !== "private" && (
                        <span title={`Shared: ${VISIBILITY_LABEL[v.visibility]}`} className="inline-flex items-center gap-1 text-[12px] font-normal text-fg-3">
                          <VisibilityIcon v={v.visibility} className="size-3.5" />
                          <span className="max-[559px]:sr-only">{VISIBILITY_LABEL[v.visibility]}</span>
                        </span>
                      )}
                      <em className="rounded-md border border-line-2 px-1.5 py-[3px] text-[11px] font-medium not-italic leading-none text-fg-3">{SCOPE_LABEL[v.scope]}{v.params.when === "soon" ? " · soon" : ""}</em>
                    </span>
                    <span className="mt-1 block truncate text-[13px] text-fg-3">{r.summary}</span>
                  </Link>
                )}
                {msg && (
                  <p role="alert" className="mt-1 text-[13px] text-[#ff8a8a]">
                    {msg}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2 text-[13px] text-fg-3">
                {r.fresh ? <span className="num rounded-full bg-accent-2/[0.16] px-2 py-[3px] text-[11.5px] font-bold leading-none text-accent-2">{r.fresh} new</span> : null}
                <span className="num min-w-[3ch] text-right text-[14px] text-fg-2">{r.n ?? ""}</span>
                <SmartListMenu
                  view={v}
                  saved={saved}
                  onRename={() => setRename({ id: v.id, draft: v.name })}
                  onMove={(d) => void move(v, d)}
                  first={at === 0}
                  last={at === sameScope.length - 1}
                  onDeleted={() => router.refresh()}
                  onError={(text) => setMessage({ id: v.id, text })}
                />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
