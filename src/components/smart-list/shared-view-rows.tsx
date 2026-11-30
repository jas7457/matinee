import Link from "next/link";
import { db } from "@/db";
import type { SharedView } from "@/lib/shared-views";
import { SCOPE_LABEL, smartListHref, summarizeView } from "@/lib/smart-list";
import { loadSummaryNames, namesFor } from "@/lib/smart-list-data";
import { resolveViewParams } from "@/lib/view-params";
import { VisibilityIcon, VISIBILITY_LABEL } from "../lists/list-ui";

/**
 * Smart lists somebody shared with the reader (Library → Smart lists "Shared with you", a profile's Smart lists): a row each, linking to
 * `/v/<id>`: name, page tag, who (when `showOwner`) and what it filters (the owner's services spelled out). Read only: nothing to manage.
 */
export async function SharedViewRows({ items, showOwner = false, hideRatings = false }: { items: SharedView[]; showOwner?: boolean; /** "Hide ratings": the lists' score rules are not spelled out. */ hideRatings?: boolean }) {
  const names = await loadSummaryNames(db);
  return (
    <ul className="divide-y divide-line border-y border-line">
      {items.map(({ view, owner, ownerServices }) => (
        <li key={view.id}>
          <Link href={smartListHref(view.id)} className="group flex items-center gap-3.5 py-3">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[16px] font-semibold leading-tight group-hover:underline group-hover:underline-offset-2">
                <span className="truncate">{view.name}</span>
                <em className="rounded-md border border-line-2 px-1.5 py-[3px] text-[11px] font-medium not-italic leading-none text-fg-3">
                  {SCOPE_LABEL[view.scope]}
                  {view.params.when === "soon" ? " · soon" : ""}
                </em>
              </span>
              <span className="mt-1 block truncate text-[13px] text-fg-3">
                {showOwner && <>by {owner.name} · </>}
                {summarizeView(resolveViewParams(view.params, ownerServices), view.scope, namesFor(names, view.scope), undefined, hideRatings)}
              </span>
            </span>
            {view.visibility === "friends" || view.visibility === "public" ? (
              <span title={VISIBILITY_LABEL[view.visibility]} className="shrink-0 text-fg-3">
                <VisibilityIcon v={view.visibility} />
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
