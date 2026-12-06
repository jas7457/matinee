import { db } from "@/db";
import type { CountryCode } from "./countries";
import { listViews, type SavedView } from "./saved-views";
import { loadSummaryNames, namesFor, viewStats, type ViewStat } from "./smart-list-data";
import { stripScoreParams } from "./hide-ratings";
import { summarizeView } from "./smart-list";
import type { ViewScope } from "./view-params";

/** What a browse page hands its filter bar about the signed-in user's smart lists. */
export type SmartListsForPage = { views: SavedView[]; summaries: Record<string, string>; fresh: Record<string, number> };

/**
 * All of a user's smart lists, a one-line summary of each, and "N new" for the ones pinned on this page (the pills' badges: at most 3 small
 * counts per page view). A failure just leaves things out.
 */
export async function loadSmartLists(userId: string, scope: ViewScope, mineServices: string, country: CountryCode, hideRatings = false): Promise<SmartListsForPage> {
  try {
    const all = await listViews(db, userId);
    // "Hide ratings": the filter bar gets the lists without their score rules and score sort (what this user's pages apply), so a list that has them still reads as active on a page that shows the same filters, its own `/v` page included. They stay saved.
    const views = hideRatings ? all.map((v) => ({ ...v, params: stripScoreParams(v.params, true, { keepMinimums: true }) })) : all;
    if (!views.length) return { views, summaries: {}, fresh: {} };
    const pinned = views.filter((v) => v.pinned && v.scope === scope);
    const [names, stats] = await Promise.all([loadSummaryNames(db), pinned.length ? viewStats(db, userId, pinned, mineServices, country, 4, hideRatings) : Promise.resolve({} as Record<string, ViewStat>)]);
    return {
      views,
      summaries: Object.fromEntries(views.map((v) => [v.id, summarizeView(v.params, v.scope, namesFor(names, v.scope), mineServices, hideRatings)])),
      fresh: Object.fromEntries(Object.entries(stats).flatMap(([id, s]) => (s.fresh ? [[id, s.fresh]] : []))),
    };
  } catch (err) {
    console.error("loading smart lists failed:", err instanceof Error ? err.message : err);
    return { views: [], summaries: {}, fresh: {} };
  }
}
