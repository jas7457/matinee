import Link from "next/link";
import { db } from "@/db";
import { listViews } from "@/lib/saved-views";
import { sharedWithMe } from "@/lib/shared-views";
import { SharedViewRows } from "../smart-list/shared-view-rows";
import { loadSummaryNames, namesFor, viewPreviews, type ViewPreview } from "@/lib/smart-list-data";
import { SCOPE_PATH, summarizeView } from "@/lib/smart-list";
import type { Prefs } from "@/lib/prefs";
import type { CountryCode } from "@/lib/countries";
import { SmartListRows, type SmartListRow } from "./smart-list-rows";
import { Section } from "./section";

/** Library → Smart lists: every smart list across the pages, with its first posters, what it filters, how many titles match and how many are new. The one place to rename, reorder, pin and delete them. */
export async function SmartListsSection({ userId, prefs, country, hideRatings = false }: { userId: string; prefs: Prefs; country: CountryCode; hideRatings?: boolean }) {
  const [views, shared] = await Promise.all([listViews(db, userId), sharedWithMe(db, userId).catch(() => [])]);
  const none: Record<string, ViewPreview> = {};
  const [names, previews] = views.length ? await Promise.all([loadSummaryNames(db), viewPreviews(db, userId, views, prefs.services ?? "", country, 3, hideRatings)]) : [null, none];
  const rows: SmartListRow[] = views.map((v) => ({
    view: v,
    summary: names ? summarizeView(v.params, v.scope, namesFor(names, v.scope), prefs.services ?? "", hideRatings) : "",
    n: previews[v.id]?.n ?? null,
    fresh: previews[v.id]?.fresh ?? null,
    posters: previews[v.id]?.posters ?? [],
  }));
  return (
    <Section id="smart-lists" title="Smart lists" count={views.length + shared.length}>
      {views.length === 0 && shared.length === 0 ? (
        <div className="mx-auto max-w-[480px] px-5 pb-6 pt-4 text-center text-fg-2">
          <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Filters that keep count for you</h3>
          <p className="leading-normal">
            Set the filters you like on a browse page, then choose <b className="font-semibold text-fg">Save as smart list</b>. Each one gets its own page, and tells you what&rsquo;s new since you last looked.
          </p>
          <p className="mt-4 flex justify-center gap-5 text-[15px] font-medium">
            <Link href={SCOPE_PATH.home} className="text-fg-2 hover:text-fg">
              At home
            </Link>
            <Link href={SCOPE_PATH.theaters} className="text-fg-2 hover:text-fg">
              In theaters
            </Link>
            <Link href={SCOPE_PATH.tv} className="text-fg-2 hover:text-fg">
              TV
            </Link>
          </p>
        </div>
      ) : (
        <div className="max-w-[820px] space-y-8">
          {views.length > 0 && (
            <div>
              {shared.length > 0 && <h3 className="mb-1 text-[15px] font-semibold text-[var(--heading)]">Your smart lists</h3>}
              <SmartListRows rows={rows} />
            </div>
          )}
          {shared.length > 0 && (
            <div>
              <h3 className="mb-1 text-[15px] font-semibold text-[var(--heading)]">Shared with you</h3>
              <SharedViewRows items={shared} showOwner hideRatings={hideRatings} />
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
