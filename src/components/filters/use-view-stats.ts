"use client";

import { useEffect, useMemo, useState } from "react";
import { viewStatsAction } from "@/app/view-actions";
import { usDay } from "@/lib/format";
import type { SavedView } from "@/lib/saved-views";
import type { ViewStat } from "@/lib/smart-list-data";
import type { ViewScope } from "@/lib/view-params";

/**
 * The counts in the Smart lists menu ("12 new", "419"). Kept in the browser (not per open): the menu opens often, every list costs queries on
 * the server and `viewStats` is rate limited, so a count is fetched once per list, last look, filters, saved services and day, and reused for
 * a few minutes. Opening loads this page's lists first, then the other pages' (two calls at most). A failed or refused call leaves the rows as
 * they are and is tried again at the next open.
 */
const TTL_MS = 5 * 60_000;
type Fetcher = (ids: string[]) => Promise<{ ok: true; stats: Record<string, ViewStat> } | { ok: false }>;
type Entry = { at: number; stat: ViewStat };

const cache = new Map<string, Entry>();
const inflight = new Set<string>();

/** What a list's counts depend on: its id, last look, filters, my saved services (when it follows them) and the day. */
export const statKey = (v: SavedView, mineCsv: string, now: Date) => [v.id, v.seenAt, JSON.stringify(v.params), v.params.services === "mine" ? mineCsv : "", usDay(now)].join("|");

/** The counts known now, by list id. */
export function knownStats(views: SavedView[], mineCsv: string, now = new Date()): Record<string, ViewStat> {
  const out: Record<string, ViewStat> = {};
  for (const v of views) {
    const e = cache.get(statKey(v, mineCsv, now));
    if (e && now.getTime() - e.at < TTL_MS) out[v.id] = e.stat;
  }
  return out;
}

/** Fetch what is missing: this page's lists in one call, then the others in a second. Resolves to true when something new was stored. */
export async function loadStats(views: SavedView[], scope: ViewScope, mineCsv: string, fetcher: Fetcher, now = new Date()): Promise<boolean> {
  const known = knownStats(views, mineCsv, now);
  const missing = views.filter((v) => !(v.id in known) && !inflight.has(statKey(v, mineCsv, now)));
  let stored = false;
  for (const group of [missing.filter((v) => v.scope === scope), missing.filter((v) => v.scope !== scope)]) {
    if (!group.length) continue;
    const keys = group.map((v) => statKey(v, mineCsv, now));
    keys.forEach((k) => inflight.add(k));
    try {
      const r = await fetcher(group.map((v) => v.id));
      if (!r.ok) break;
      for (const v of group) {
        const stat = r.stats[v.id];
        if (stat) {
          cache.set(statKey(v, mineCsv, now), { at: now.getTime(), stat });
          stored = true;
        }
      }
    } catch {
      break;
    } finally {
      keys.forEach((k) => inflight.delete(k));
    }
  }
  return stored;
}

/** Forget everything (tests). */
export const clearViewStats = () => {
  cache.clear();
  inflight.clear();
};

const fetchStats: Fetcher = async (ids) => {
  const r = await viewStatsAction({ ids });
  return r.ok ? { ok: true, stats: r.stats } : { ok: false };
};

/** The counts of these lists, loading what is missing while `enabled` (the menu is open). */
export function useViewStats(views: SavedView[], scope: ViewScope, mineCsv: string, enabled: boolean) {
  const [tick, setTick] = useState(0);
  // A stable signature of what the counts depend on, so a new array with the same lists doesn't reload anything.
  const sig = views.map((v) => statKey(v, mineCsv, new Date())).join("\n");
  useEffect(() => {
    if (!enabled || !views.length) return;
    let live = true;
    void loadStats(views, scope, mineCsv, fetchStats).then((stored) => {
      if (live && stored) setTick((n) => n + 1);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` stands for `views`, `scope` and `mineCsv`
  }, [sig, enabled]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `tick` says the cache changed
  return useMemo(() => knownStats(views, mineCsv), [sig, tick]);
}
