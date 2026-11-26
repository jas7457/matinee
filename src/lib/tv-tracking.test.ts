import { describe, expect, it } from "vitest";
import {
  announcedText,
  computeProgress,
  dropKey,
  dropText,
  epKey,
  isDue,
  listRefreshDays,
  modeTypes,
  newEpisodesSince,
  onServicesText,
  seasonDrops,
  seasonIsAiring,
  shelfDefaultTypes,
  shouldAutoComplete,
  showDrops,
  statusAfterChange,
  tvNotificationText,
  wantsTvNotification,
  type EpisodeLite,
} from "./tv-tracking";

/** Episodes 1..n of a season; `dates[i]` = air date of episode i+1. */
const season = (s: number, dates: (string | null)[]): EpisodeLite[] => dates.map((airDate, i) => ({ season: s, episode: i + 1, airDate }));
const weekly = (start: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(start) + i * 7 * 86_400_000).toISOString().slice(0, 10));

describe("drops: the real patterns", () => {
  it("weekly (Severance S2): one drop per episode", () => {
    const drops = seasonDrops(season(2, weekly("2025-01-17", 10)));
    expect(drops).toHaveLength(10);
    expect(drops.every((d) => d.kind === "episode" && d.count === 1 && d.part === null)).toBe(true);
    expect(drops[0]).toMatchObject({ date: "2025-01-17", first: 1, last: 1, premiere: true });
    expect(drops[4]).toMatchObject({ date: "2025-02-14", first: 5, premiere: false });
    expect(dropText({ showName: "Severance", ...drops[4], part: drops[4].part })).toBe("Severance: new episode, S2 E5");
  });

  it("all at once (The Bear S3): one drop for the whole season", () => {
    const drops = seasonDrops(season(3, Array(10).fill("2024-06-26")));
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ kind: "season", count: 10, total: 10, premiere: true, part: null });
    expect(dropText({ showName: "The Bear", ...drops[0] })).toBe("The Bear: Season 3 is out, all 10 episodes");
  });

  it("split season (Wednesday S2, 4 + 4): Part 1 and Part 2", () => {
    const drops = seasonDrops(season(2, [...Array(4).fill("2025-08-06"), ...Array(4).fill("2025-09-03")]));
    expect(drops.map((d) => [d.kind, d.part, d.parts, d.count, d.premiere])).toEqual([
      ["part", 1, 2, 4, true],
      ["part", 2, 2, 4, false],
    ]);
    expect(dropText({ showName: "Wednesday", ...drops[1] })).toBe("Wednesday: Season 2 Part 2 is out, 4 episodes");
    expect(dropKey(drops[1])).toBe("S2-2025-09-03");
  });

  it("premiere batch (3 episodes, then weekly): one premiere alert, then single episodes", () => {
    const drops = seasonDrops(season(1, ["2025-05-01", "2025-05-01", "2025-05-01", ...weekly("2025-05-08", 5)]));
    expect(drops).toHaveLength(6);
    expect(drops[0]).toMatchObject({ kind: "premiere", count: 3, first: 1, last: 3, premiere: true, part: null });
    expect(drops.slice(1).every((d) => d.kind === "episode")).toBe(true);
    expect(dropText({ showName: "Show", ...drops[0] })).toBe("Show: Season 1 is out, first 3 episodes");
  });

  it("a double episode mid-season is 'episodes', not a part", () => {
    const drops = seasonDrops(season(1, ["2025-01-01", "2025-01-08", "2025-01-15", "2025-01-15", "2025-01-22", "2025-01-29"]));
    expect(drops[2]).toMatchObject({ kind: "episodes", first: 3, last: 4, count: 2, part: null });
    expect(dropText({ showName: "S", ...drops[2] })).toBe("S: new episodes, S1 E3–4");
  });

  it("premiere 2 + weekly + double finale is not 'parts' (multi-episode days are under 75% of the season)", () => {
    const drops = seasonDrops(season(1, ["2025-01-01", "2025-01-01", "2025-01-08", "2025-01-15", "2025-01-22", "2025-01-29", "2025-02-05", "2025-02-12", "2025-02-12"].map((d) => d)));
    expect(drops.some((d) => d.kind === "part")).toBe(false);
    expect(drops[0].kind).toBe("premiere");
  });

  it("undated episodes are not release days; TMDB's declared count completes the 'whole season' test", () => {
    expect(seasonDrops(season(1, [null, null]))).toEqual([]);
    // 3 of 8 known and dated: a premiere batch, not the whole season.
    expect(seasonDrops(season(1, ["2025-01-01", "2025-01-01", "2025-01-01"]), 8)[0].kind).toBe("premiere");
    expect(seasonDrops(season(1, ["2025-01-01", "2025-01-01", "2025-01-01"]))[0].kind).toBe("season");
  });

  it("showDrops: seasons are separate drops, specials are not release days, sorted by date", () => {
    const eps = [...season(1, ["2025-03-01"]), ...season(2, ["2025-02-01"]), ...season(0, ["2025-01-01"])];
    const drops = showDrops(eps);
    expect(drops.map((d) => [d.season, d.date])).toEqual([[2, "2025-02-01"], [1, "2025-03-01"]]);
  });
});

describe("notification copy", () => {
  it("announced / services / dispatcher", () => {
    expect(announcedText({ showName: "Severance", season: 3, date: "2026-03-04" }, "2026-01-01")).toBe("Severance: Season 3 announced, coming Mar 4");
    expect(onServicesText({ showName: "X", services: ["Netflix", "Hulu", "Max", "Peacock"] })).toBe("X is now on Netflix, Hulu, Max");
    expect(onServicesText({ showName: "X", services: [] })).toBe("X is now streaming");
    expect(tvNotificationText({ type: "tv_on_your_services", payload: { showName: "X", posterPath: null, services: ["Netflix"] } })).toBe("X is now on Netflix");
  });
});

describe("progress", () => {
  const eps = [...season(1, ["2024-01-01", "2024-01-08", "2024-01-15"]), ...season(2, ["2025-01-01", "2025-01-08", "2099-01-01"]), ...season(0, ["2023-12-25"])];
  const today = "2025-06-01";
  const w = (...k: [number, number][]) => new Set(k.map(([s, e]) => epKey(s, e)));

  it("nothing watched: up next is the first aired episode, specials never count", () => {
    const p = computeProgress(eps, w(), today);
    expect(p).toMatchObject({ aired: 5, watched: 0, pct: 0, caughtUp: false, complete: false, started: false, upNext: { season: 1, episode: 1 }, behind: 5 });
    expect(p.seasons.map((s) => [s.season, s.total, s.aired])).toEqual([[1, 3, 3], [2, 3, 2]]);
    expect(p.specials).toMatchObject({ season: 0, aired: 1 });
  });

  it("up next follows the furthest watched episode; gaps stay counted but don't block 'caught up'", () => {
    const p = computeProgress(eps, w([1, 1], [1, 3]), today);
    expect(p.upNext).toEqual({ season: 2, episode: 1 });
    expect(p.behind).toBe(2);
    expect(p.seasons[0]).toMatchObject({ watched: 2, pct: 66, complete: false });
    const q = computeProgress(eps, w([2, 2]), today); // skipped ahead to the latest aired episode
    expect(q).toMatchObject({ caughtUp: true, complete: false, upNext: null, behind: 0 });
  });

  it("complete = every aired episode watched; a future episode doesn't count", () => {
    const p = computeProgress(eps, w([1, 1], [1, 2], [1, 3], [2, 1], [2, 2]), today);
    expect(p).toMatchObject({ complete: true, caughtUp: true, pct: 100, upNext: null });
    expect(p.seasons[1]).toMatchObject({ aired: 2, total: 3, complete: true });
  });

  it("nothing aired yet / a show with no episodes", () => {
    expect(computeProgress([], w(), today)).toMatchObject({ aired: 0, pct: 0, upNext: null, caughtUp: false, complete: false, lastAired: null });
    expect(computeProgress(season(1, ["2099-01-01"]), w(), today).upNext).toBeNull();
  });

  it("newEpisodesSince: aired after the day you finished and not watched", () => {
    const list = season(1, ["2025-01-01", "2025-03-01", "2025-04-01", "2099-01-01"]);
    expect(newEpisodesSince(list, w([1, 1]), "2025-02-01", today).map((e) => e.episode)).toEqual([2, 3]);
    expect(newEpisodesSince(list, w([1, 1], [1, 2]), "2025-02-01", today).map((e) => e.episode)).toEqual([3]);
  });
});

describe("status follows progress", () => {
  const prog = (complete: boolean) => ({ complete });
  it("marking puts a show on Watching (from nothing, Want to watch, Stopped and Watched)", () => {
    for (const current of [null, "want_to_watch", "stopped", "watched"]) expect(statusAfterChange({ current, action: "mark", changed: true, progress: prog(false), ended: false })).toBe("watching");
    expect(statusAfterChange({ current: "watching", action: "mark", changed: true, progress: prog(false), ended: false })).toBeNull();
  });
  it("an ended show that is fully watched becomes Watched; a returning one stays Watching (caught up is derived)", () => {
    expect(statusAfterChange({ current: "watching", action: "mark", changed: true, progress: prog(true), ended: true })).toBe("watched");
    expect(statusAfterChange({ current: "watching", action: "mark", changed: true, progress: prog(true), ended: false })).toBeNull();
    expect(statusAfterChange({ current: "watched", action: "mark", changed: true, progress: prog(true), ended: false })).toBe("watching");
  });
  it("nothing changed → nothing moves; unmarking a Watched show that is no longer complete goes back to Watching; other shelves stay", () => {
    expect(statusAfterChange({ current: "want_to_watch", action: "mark", changed: false, progress: prog(false), ended: false })).toBeNull();
    expect(statusAfterChange({ current: "watched", action: "unmark", changed: true, progress: prog(false), ended: true })).toBe("watching");
    expect(statusAfterChange({ current: "watched", action: "unmark", changed: true, progress: prog(true), ended: true })).toBeNull();
    expect(statusAfterChange({ current: "stopped", action: "unmark", changed: true, progress: prog(false), ended: false })).toBeNull();
    expect(statusAfterChange({ current: "watching", action: "unmark", changed: true, progress: prog(false), ended: false })).toBeNull();
  });
  it("the sync's auto-complete needs: on Watching, started, ended, complete", () => {
    const base = { current: "watching", started: true, ended: true, progress: prog(true) };
    expect(shouldAutoComplete(base)).toBe(true);
    for (const o of [{ current: "watched" }, { current: "stopped" }, { started: false }, { ended: false }, { progress: prog(false) }]) expect(shouldAutoComplete({ ...base, ...o })).toBe(false);
  });
});

describe("who wants which notification", () => {
  const w = (type: Parameters<typeof wantsTvNotification>[0]["type"], shelf: string | null, mode: "all" | "seasons" | "off" | null = null, globalEnabled = true) => wantsTvNotification({ type, shelf, mode, globalEnabled });

  it("shelf defaults", () => {
    expect(shelfDefaultTypes("watching")).toEqual(["tv_new_episodes", "tv_season_announced", "tv_season_premiere"]);
    expect(shelfDefaultTypes("watched")).toEqual(["tv_season_announced", "tv_season_premiere"]);
    expect(shelfDefaultTypes("want_to_watch")).toEqual(["tv_on_your_services", "tv_season_announced"]);
    expect(shelfDefaultTypes("stopped")).toEqual([]);
    expect(shelfDefaultTypes(null)).toEqual([]);
    expect(w("tv_new_episodes", "watching")).toBe(true);
    expect(w("tv_new_episodes", "watched")).toBe(false); // a Watched show doesn't alert about every episode
    expect(w("tv_on_your_services", "want_to_watch")).toBe(true);
    expect(w("tv_season_premiere", "want_to_watch")).toBe(false);
    for (const t of ["tv_new_episodes", "tv_season_announced", "tv_season_premiere", "tv_on_your_services"] as const) expect(w(t, "stopped")).toBe(false);
  });

  it("per-title modes override the shelf: seasons suppresses drops, all adds them, off silences", () => {
    expect(w("tv_new_episodes", "watching", "seasons")).toBe(false);
    expect(w("tv_season_announced", "watching", "seasons")).toBe(true);
    expect(w("tv_season_premiere", "watched", "seasons")).toBe(true);
    expect(w("tv_new_episodes", "watched", "all")).toBe(true);
    expect(w("tv_new_episodes", "stopped", "all")).toBe(true); // an explicit choice beats the shelf default
    expect(w("tv_season_announced", "watching", "off")).toBe(false);
    expect(modeTypes("off")).toEqual([]);
  });

  it("a global off beats every per-title mode", () => {
    for (const mode of ["all", "seasons", null] as const) expect(w("tv_season_announced", "watching", mode, false)).toBe(false);
    expect(w("tv_new_episodes", "watching", "all", false)).toBe(false);
  });
});

describe("refresh cadence", () => {
  const today = "2025-06-15";
  it("airing = a recent or future episode, or an undated / recent announced season", () => {
    expect(seasonIsAiring({ lastEpisodeDate: "2025-06-10", airDate: "2025-04-01" }, today)).toBe(true);
    expect(seasonIsAiring({ lastEpisodeDate: "2099-01-01", airDate: "2025-04-01" }, today)).toBe(true);
    expect(seasonIsAiring({ lastEpisodeDate: "2025-01-10", airDate: "2025-01-01" }, today)).toBe(false);
    expect(seasonIsAiring({ lastEpisodeDate: null, airDate: null }, today)).toBe(true);
    expect(seasonIsAiring({ lastEpisodeDate: null, airDate: "2020-01-01" }, today)).toBe(false);
  });
  it("list cadence and dueness", () => {
    expect(listRefreshDays({ airing: true, ended: false })).toBe(1);
    expect(listRefreshDays({ airing: false, ended: false })).toBe(3);
    expect(listRefreshDays({ airing: false, ended: true })).toBe(7);
    const now = new Date("2025-06-15T12:00:00Z");
    expect(isDue(null, 1, now)).toBe(true);
    expect(isDue(new Date("2025-06-14T10:00:00Z"), 1, now)).toBe(true); // ~26 h
    expect(isDue(new Date("2025-06-15T06:00:00Z"), 1, now)).toBe(false);
  });
});
