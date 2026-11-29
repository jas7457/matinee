import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedView } from "@/lib/saved-views";

vi.mock("@/app/view-actions", () => ({ viewStatsAction: async () => ({ ok: true, stats: {} }) }));

import { clearViewStats, knownStats, loadStats, statKey } from "./use-view-stats";

const view = (n: number, over: Partial<SavedView> = {}): SavedView => ({ id: `00000000-0000-4000-8000-00000000000${n}`, scope: "home", name: `L${n}`, params: { rt: "80" }, pinned: false, seenAt: "2026-11-20T15:00:00Z", ...over });
const ok = (stats: Record<string, { n: number; fresh: number | null }>) => ({ ok: true as const, stats });
const day = new Date("2026-11-21T12:00:00Z");

describe("the menu's counts are kept in the browser", () => {
  beforeEach(() => clearViewStats());

  it("this page's lists are asked for first, the other pages' in a second call", async () => {
    const views = [view(1, { scope: "tv" }), view(2), view(3, { scope: "theaters" }), view(4)];
    const calls: string[][] = [];
    const fetcher = vi.fn(async (ids: string[]) => {
      calls.push(ids);
      return ok(Object.fromEntries(ids.map((id) => [id, { n: 1, fresh: 0 }])));
    });
    expect(await loadStats(views, "home", "", fetcher, day)).toBe(true);
    expect(calls).toEqual([[views[1].id, views[3].id], [views[0].id, views[2].id]]);
    expect(Object.keys(knownStats(views, "", day))).toHaveLength(4);
  });

  it("opening the menu again asks for nothing until the counts are old, a list changes or the day turns", async () => {
    const v = view(1);
    const fetcher = vi.fn(async () => ok({ [v.id]: { n: 5, fresh: 2 } }));
    await loadStats([v], "home", "", fetcher, day);
    await loadStats([v], "home", "", fetcher, day);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(knownStats([v], "", day)[v.id]).toEqual({ n: 5, fresh: 2 });
    // a new array with the same list is the same list
    await loadStats([{ ...v }], "home", "", fetcher, day);
    expect(fetcher).toHaveBeenCalledTimes(1);
    // a look (seenAt), a filter change or a new day is a new question
    await loadStats([{ ...v, seenAt: "2026-11-21T10:00:00Z" }], "home", "", fetcher, day);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await loadStats([{ ...v, params: { rt: "90" } }], "home", "", fetcher, day);
    expect(fetcher).toHaveBeenCalledTimes(3);
    await loadStats([v], "home", "", fetcher, new Date("2026-11-23T12:00:00Z"));
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("a list that follows my services is asked again when my services change; others aren't", () => {
    const mine = view(1, { params: { services: "mine" } });
    expect(statKey(mine, "netflix", day)).not.toBe(statKey(mine, "hulu", day));
    expect(statKey(view(2), "netflix", day)).toBe(statKey(view(2), "hulu", day));
  });

  it("a refused or failed call stores nothing (so the next open tries again), and doesn't ask for the rest", async () => {
    const views = [view(1), view(2, { scope: "tv" })];
    const refused = vi.fn(async () => ({ ok: false as const }));
    expect(await loadStats(views, "home", "", refused, day)).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1); // the second group wasn't tried
    expect(knownStats(views, "", day)).toEqual({});
    const boom = vi.fn(async () => {
      throw new Error("network");
    });
    expect(await loadStats(views, "home", "", boom, day)).toBe(false);
    const fine = vi.fn(async (ids: string[]) => ok(Object.fromEntries(ids.map((id) => [id, { n: 1, fresh: null }]))));
    expect(await loadStats(views, "home", "", fine, day)).toBe(true);
    expect(Object.keys(knownStats(views, "", day))).toHaveLength(2);
  });

  it("a list being loaded isn't asked for twice (two menus opened at once)", async () => {
    const v = view(1);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetcher = vi.fn(async () => {
      await gate;
      return ok({ [v.id]: { n: 1, fresh: 0 } });
    });
    const first = loadStats([v], "home", "", fetcher, day);
    const second = loadStats([v], "home", "", fetcher, day);
    release();
    await Promise.all([first, second]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("counts expire", () => {
  beforeEach(() => clearViewStats());
  it("after five minutes they are asked for again", async () => {
    const v = view(1);
    const fetcher = vi.fn(async () => ok({ [v.id]: { n: 1, fresh: 0 } }));
    const t0 = new Date("2026-11-21T12:00:00Z");
    await loadStats([v], "home", "", fetcher, t0);
    expect(knownStats([v], "", new Date(t0.getTime() + 4 * 60_000))[v.id]).toBeDefined();
    expect(knownStats([v], "", new Date(t0.getTime() + 5 * 60_000))[v.id]).toBeUndefined();
    await loadStats([v], "home", "", fetcher, new Date(t0.getTime() + 6 * 60_000));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
