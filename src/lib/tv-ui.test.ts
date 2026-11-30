import { describe, expect, it } from "vitest";
import {
  applyEpisode,
  applyEpisodeTake,
  applyRating,
  applySeasonTake,
  bellMenu,
  bellState,
  episodeControl,
  reviewCountText,
  applySeason,
  dropLabel,
  earlierPrompt,
  effectiveNotifyMode,
  episodeCode,
  fmtWeekdayDate,
  introHeadline,
  parsePendingTv,
  progressHeadline,
  rangeLabel,
  reconcile,
  seasonLabel,
  seasonProgressLine,
  seasonStat,
  shelfNotifyDefault,
  splitShowName,
  toEpisodeUI,
  toTrackingData,
  tvNotificationHref,
  watchedTotal,
  type EpisodeUI,
  type SeasonUI,
  type Tracking,
  type TrackingData,
} from "./tv-ui";
import type { EpisodeView, ShowProgress } from "./tv-watch";

const TODAY = "2026-11-26"; // a Thursday

const season = (n: number, over: Partial<SeasonUI> = {}): SeasonUI => ({ season: n, name: null, airDate: "2025-01-01", total: 4, aired: 4, watched: 0, pct: 0, complete: false, upcoming: false, rating: null, ...over });
const eps = (s: number, n: number, over: Partial<EpisodeUI> = {}): EpisodeUI[] => Array.from({ length: n }, (_, i) => ({ season: s, episode: i + 1, name: `E${i + 1}`, airDate: "2025-01-01", runtime: 45, stillPath: null, overview: null, aired: true, watched: false, ...over }));
const data = (over: Partial<TrackingData> = {}): TrackingData => ({
  showId: 1,
  ended: false,
  shelf: "watching",
  hasEpisodes: true,
  seasons: [season(1), season(2)],
  specials: null,
  aired: 8,
  watched: 0,
  started: false,
  caughtUp: false,
  complete: false,
  assumed: false,
  upNext: { season: 1, episode: 1, name: "Pilot" },
  nextDrop: null,
  ...over,
});
const tracking = (d = data(), episodes: Tracking["episodes"] = {}): Tracking => ({ data: d, episodes });

describe("progressHeadline", () => {
  it("12 of 19 episodes · Up next S2 E5 “Title”", () => {
    const t = data({ aired: 19, watched: 12, started: true, upNext: { season: 2, episode: 5, name: "Hide and Seek" } });
    expect(progressHeadline(t, { today: TODAY })).toBe("12 of 19 episodes · Up next S2 E5 “Hide and Seek”");
  });
  it("leaves the up-next part out while a change waits for the server", () => {
    const t = data({ aired: 19, watched: 12, started: true, upNext: { season: 2, episode: 5, name: "X" } });
    expect(progressHeadline(t, { today: TODAY, pending: true })).toBe("12 of 19 episodes");
  });
  it("nothing watched yet starts at the first episode; a missing title is fine", () => {
    expect(progressHeadline(data({ aired: 8, upNext: { season: 1, episode: 1, name: null } }), { today: TODAY })).toBe("0 of 8 episodes · Up next S1 E1");
    expect(progressHeadline(data({ aired: 1, upNext: { season: 1, episode: 1, name: "Pilot" } }), { today: TODAY })).toBe("0 of 1 episode · Up next S1 E1 “Pilot”");
  });
  it("caught up on a returning show names the next release; without a date just says so", () => {
    const caught = data({ aired: 8, watched: 8, started: true, caughtUp: true, complete: true, upNext: null });
    expect(progressHeadline({ ...caught, nextDrop: { date: "2026-12-04", kind: "episode", season: 2 } }, { today: TODAY })).toBe("Caught up · next episode Fri Dec 4");
    expect(progressHeadline({ ...caught, nextDrop: { date: "2027-03-04", kind: "season", season: 3 } }, { today: TODAY })).toBe("Caught up · Season 3 Thu Mar 4, 2027");
    expect(progressHeadline(caught, { today: TODAY })).toBe("Caught up");
  });
  it("finished = complete and ended", () => {
    expect(progressHeadline(data({ ended: true, aired: 8, watched: 8, started: true, caughtUp: true, complete: true, upNext: null }), { today: TODAY })).toBe("Finished");
  });
  it("caught up with gaps left on purpose is still caught up", () => {
    expect(progressHeadline(data({ aired: 8, watched: 6, started: true, caughtUp: true, complete: false, upNext: null }), { today: TODAY })).toBe("Caught up");
  });
  it("nothing aired: the premiere date, or not aired yet; no episodes cached: no line", () => {
    expect(progressHeadline(data({ aired: 0, upNext: null, nextDrop: { date: "2026-12-04", kind: "premiere", season: 1 } }), { today: TODAY })).toBe("Premieres Fri Dec 4");
    expect(progressHeadline(data({ aired: 0, upNext: null }), { today: TODAY })).toBe("Not aired yet");
    expect(progressHeadline(data({ hasEpisodes: false }), { today: TODAY })).toBeNull();
  });
});

describe("introHeadline (signed out / nothing marked)", () => {
  const two = [season(1, { total: 9 }), season(2, { total: 10 })];
  it("signed out: seasons · episodes · the next season", () => {
    expect(introHeadline(data({ seasons: [...two, season(3, { upcoming: true, aired: 0, total: 0, airDate: null })] }), { today: TODAY })).toBe("2 seasons · 19 episodes · Season 3 date to be announced");
    expect(introHeadline(data({ seasons: [...two, season(3, { upcoming: true, aired: 0, total: 0, airDate: "2026-12-04" })] }), { today: TODAY })).toBe("2 seasons · 19 episodes · Season 3 premieres Fri Dec 4");
    expect(introHeadline(data({ seasons: two, nextDrop: { date: "2026-12-04", kind: "episode", season: 2 } }), { today: TODAY })).toBe("2 seasons · 19 episodes · next episode Fri Dec 4");
    expect(introHeadline(data({ seasons: [season(1, { total: 1 })] }), { today: TODAY })).toBe("1 season · 1 episode");
    expect(introHeadline(data({ hasEpisodes: false }), { today: TODAY })).toBeNull();
  });
  it("signed in, nothing marked: start here", () => {
    expect(introHeadline(data({ seasons: two }), { today: TODAY, start: true })).toBe("19 episodes · Start with S1 E1");
  });
});

describe("small copy helpers", () => {
  it("weekday dates (year only when it isn't this year)", () => {
    expect(fmtWeekdayDate("2026-12-04", TODAY)).toBe("Fri Dec 4");
    expect(fmtWeekdayDate("2027-01-01", TODAY)).toBe("Fri Jan 1, 2027");
  });
  it("season stat: watched of aired, to-air tail, upcoming", () => {
    expect(seasonStat(season(1, { watched: 4, aired: 10, total: 10 }), TODAY)).toBe("4 of 10 watched");
    expect(seasonStat(season(2, { watched: 2, aired: 3, total: 8 }), TODAY)).toBe("2 of 3 watched · 5 to air");
    expect(seasonStat(season(3, { upcoming: true, aired: 0, airDate: "2027-03-04" }), TODAY)).toBe("Premieres Mar 4, 2027");
    expect(seasonStat(season(3, { upcoming: true, aired: 0, airDate: null }), TODAY)).toBe("Date to be announced");
  });
  it("labels", () => {
    expect(seasonLabel(2)).toBe("Season 2");
    expect(seasonLabel(0)).toBe("Specials");
    expect(episodeCode(2, 5)).toBe("S2 E5");
    expect(seasonProgressLine({ season: 3, watched: 4, aired: 10 })).toBe("S3 · 4 of 10");
    expect(rangeLabel([1, 2, 3, 5])).toBe("1–3, 5");
    expect(rangeLabel([2, 1])).toBe("1, 2");
    expect(rangeLabel([4])).toBe("4");
  });
  it("drop labels for the schedule", () => {
    const d = { season: 2, first: 5, last: 5, count: 1, part: null };
    expect(dropLabel({ ...d, kind: "episode" })).toBe("S2 E5");
    expect(dropLabel({ ...d, kind: "episodes", first: 3, last: 4, count: 2 })).toBe("S2 E3–4");
    expect(dropLabel({ ...d, kind: "season", count: 10 })).toBe("Season 2 · all 10 episodes");
    expect(dropLabel({ ...d, kind: "part", part: 2, count: 4 })).toBe("Season 2 Part 2 · 4 episodes");
    expect(dropLabel({ ...d, kind: "premiere", count: 3 })).toBe("Season 2 premiere · first 3 episodes");
  });
});

describe("“Also mark earlier episodes watched?”", () => {
  it("asks about the unwatched aired episodes before the tapped one in its season", () => {
    const t = tracking(data({ seasons: [season(1, { watched: 0 })] }), { 1: eps(1, 6) });
    expect(earlierPrompt(t, 1, 6)).toEqual({ count: 5, text: "Also mark episodes 1–5 watched?" });
    expect(earlierPrompt(t, 1, 2)).toEqual({ count: 1, text: "Also mark episode 1 watched?" });
  });
  it("doesn't ask for the first episode, nor when the earlier ones are watched, nor for unaired ones", () => {
    const list = eps(1, 6).map((e) => ({ ...e, watched: e.episode <= 3, aired: e.episode <= 5 }));
    const t = tracking(data(), { 1: list });
    expect(earlierPrompt(t, 1, 1)).toBeNull();
    expect(earlierPrompt(t, 1, 4)).toBeNull();
    expect(earlierPrompt(t, 1, 5)).toEqual({ count: 1, text: "Also mark episode 4 watched?" });
    const gap = tracking(data(), { 1: eps(1, 6).map((e) => ({ ...e, watched: e.episode === 2, aired: e.episode !== 4 })) });
    expect(earlierPrompt(gap, 1, 6)?.text).toBe("Also mark episodes 1, 3, 5 watched?");
  });
  it("counts earlier seasons too (whole, by their progress) and never asks about specials", () => {
    const t = tracking(data({ seasons: [season(1, { aired: 4, watched: 1 }), season(2)] }), { 2: eps(2, 3) });
    expect(earlierPrompt(t, 2, 3)).toEqual({ count: 3 + 2, text: "Also mark 5 earlier episodes watched?" });
    expect(earlierPrompt(tracking(data(), { 0: eps(0, 3) }), 0, 3)).toBeNull();
  });
});

describe("optimistic updates", () => {
  const base = () =>
    tracking(data({ seasons: [season(1), season(2)], aired: 8 }), { 1: eps(1, 4), 2: eps(2, 4) });

  it("checking an episode updates its flag, the season and the totals", () => {
    const t = applyEpisode(base(), { season: 1, episode: 2, watched: true });
    expect(t.episodes[1].map((e) => e.watched)).toEqual([false, true, false, false]);
    expect(t.data.seasons[0]).toMatchObject({ watched: 1, pct: 25, complete: false });
    expect(t.data).toMatchObject({ watched: 1, started: true, aired: 8 });
  });
  it("is idempotent and ignores unaired / unknown episodes", () => {
    const once = applyEpisode(base(), { season: 1, episode: 2, watched: true });
    expect(applyEpisode(once, { season: 1, episode: 2, watched: true })).toBe(once);
    const future = tracking(data(), { 1: eps(1, 2, { aired: false }) });
    expect(applyEpisode(future, { season: 1, episode: 1, watched: true })).toBe(future);
    expect(applyEpisode(base(), { season: 9, episode: 1, watched: true }).data.watched).toBe(0);
  });
  it("includeEarlier marks every earlier aired episode: this season's loaded ones and earlier seasons whole", () => {
    const t = applyEpisode(base(), { season: 2, episode: 3, watched: true, includeEarlier: true });
    expect(t.episodes[2].map((e) => e.watched)).toEqual([true, true, true, false]);
    expect(t.episodes[1].every((e) => e.watched)).toBe(true);
    expect(t.data.seasons.map((s) => s.watched)).toEqual([4, 3]);
    expect(t.data.watched).toBe(7);
  });
  it("earlier seasons that were never opened are counted from their aired total", () => {
    const t = applyEpisode(tracking(data(), { 2: eps(2, 4) }), { season: 2, episode: 1, watched: true, includeEarlier: true });
    expect(t.data.seasons.map((s) => s.watched)).toEqual([4, 1]);
  });
  it("includeEarlier on an already watched episode still marks the ones before it", () => {
    const first = applyEpisode(base(), { season: 1, episode: 3, watched: true });
    const second = applyEpisode(first, { season: 1, episode: 3, watched: true, includeEarlier: true });
    expect(second.episodes[1].map((e) => e.watched)).toEqual([true, true, true, false]);
    expect(second.data.watched).toBe(3);
  });
  it("unchecking lowers the counts and can't go below zero", () => {
    const on = applyEpisode(base(), { season: 1, episode: 1, watched: true });
    const off = applyEpisode(on, { season: 1, episode: 1, watched: false });
    expect(off.data.seasons[0]).toMatchObject({ watched: 0, pct: 0 });
    expect(off.data.watched).toBe(0);
  });
  it("finishing every aired episode completes the show (caught up, no up next)", () => {
    let t = tracking(data({ seasons: [season(1, { aired: 2, total: 2 })], aired: 2 }), { 1: eps(1, 2) });
    t = applyEpisode(t, { season: 1, episode: 1, watched: true });
    expect(t.data.complete).toBe(false);
    t = applyEpisode(t, { season: 1, episode: 2, watched: true });
    expect(t.data).toMatchObject({ complete: true, caughtUp: true, upNext: null });
    expect(t.data.seasons[0].complete).toBe(true);
  });
  it("specials only touch the specials and never the totals", () => {
    const t0 = tracking(data({ specials: season(0, { aired: 2, total: 2 }) }), { 0: eps(0, 2) });
    const t = applyEpisode(t0, { season: 0, episode: 1, watched: true });
    expect(t.data.specials?.watched).toBe(1);
    expect(t.data.watched).toBe(0);
    expect(t.data.seasons.every((s) => s.watched === 0)).toBe(true);
    expect(watchedTotal(t.data)).toBe(1);
  });
  it("marking a season watched checks its aired episodes (not the unaired); unmarking clears it", () => {
    const mixed = tracking(data({ seasons: [season(1, { aired: 3, total: 4 })], aired: 3 }), { 1: eps(1, 4).map((e) => ({ ...e, aired: e.episode <= 3 })) });
    const on = applySeason(mixed, { season: 1, watched: true });
    expect(on.episodes[1].map((e) => e.watched)).toEqual([true, true, true, false]);
    expect(on.data.seasons[0]).toMatchObject({ watched: 3, pct: 100, complete: true });
    expect(on.data.complete).toBe(true);
    const off = applySeason(on, { season: 1, watched: false });
    expect(off.episodes[1].every((e) => !e.watched)).toBe(true);
    expect(off.data.seasons[0]).toMatchObject({ watched: 0, complete: false });
  });
  it("a rating changes only that season", () => {
    const t = applyRating(base(), 2, 14);
    expect(t.data.seasons.map((s) => s.rating)).toEqual([null, 14]);
    expect(applyRating(t, 2, null).data.seasons[1].rating).toBeNull();
  });
  it("the server's answer replaces the numbers and keeps the opened episodes", () => {
    const optimistic = applyEpisode(base(), { season: 1, episode: 2, watched: true });
    const server = data({ watched: 1, started: true, upNext: { season: 1, episode: 1, name: "E1" }, seasons: [season(1, { watched: 1, pct: 25 }), season(2)] });
    const t = reconcile(optimistic, server);
    expect(t.data).toBe(server);
    expect(t.episodes).toBe(optimistic.episodes);
  });
});

describe("server shapes → browser shapes", () => {
  const sv = (over: Partial<SeasonUI> = {}) => ({ season: 1, name: "Season 1", airDate: "2025-01-01", total: 4, aired: 4, watched: 0, pct: 0, complete: false, upcoming: false, rating: null, posterPath: null, ...over });
  const progress = (over: Partial<ShowProgress> = {}): ShowProgress =>
    ({
      showId: 1,
      showStatus: "Ended",
      ended: true,
      shelf: "watching",
      hasEpisodes: true,
      seasons: [sv(), sv({ season: 2 })],
      specials: null,
      aired: 8,
      watched: 0,
      pct: 0,
      started: false,
      caughtUp: false,
      complete: false,
      upNext: { season: 1, episode: 1, name: "Pilot" } as EpisodeView,
      behind: 8,
      newEpisodes: 0,
      lastWatchedAt: null,
      upcomingDrops: [{ date: "2026-12-04", kind: "episode", season: 3 }] as ShowProgress["upcomingDrops"],
      suggestedShelf: null,
      notify: { mode: null, effective: [] },
      ...over,
    }) as ShowProgress;

  it("keeps the numbers, drops the dates", () => {
    const d = toTrackingData(progress({ watched: 2, started: true }));
    expect(d).toMatchObject({ showId: 1, ended: true, shelf: "watching", aired: 8, watched: 2, started: true, assumed: false, upNext: { season: 1, episode: 1, name: "Pilot" }, nextDrop: { date: "2026-12-04", kind: "episode", season: 3 } });
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });
  it("a Watched show without episode watches reads as everything watched", () => {
    const d = toTrackingData(progress({ shelf: "watched" }));
    expect(d).toMatchObject({ assumed: true, watched: 8, complete: true, caughtUp: true, started: true, upNext: null });
    expect(d.seasons.map((s) => [s.watched, s.pct, s.complete])).toEqual([[4, 100, true], [4, 100, true]]);
    expect(watchedTotal(d)).toBe(0); // nothing stored: the remove menu has nothing to clear
    expect(toTrackingData(progress({ shelf: "watched", started: true, watched: 3 })).assumed).toBe(false);
    expect(toTrackingData(progress({ shelf: "watching" })).assumed).toBe(false);
  });
  it("episodes of an assumed show are watched when aired (specials never)", () => {
    const e = (over: Partial<EpisodeView>): EpisodeView => ({ season: 1, episode: 1, name: "x", airDate: "2020-01-01", runtime: 1, stillPath: null, overview: null, aired: true, watched: false, watchedAt: null, imdbRating: null, imdbId: null, ...over });
    expect(toEpisodeUI(e({}), true).watched).toBe(true);
    expect(toEpisodeUI(e({ aired: false }), true).watched).toBe(false);
    expect(toEpisodeUI(e({ season: 0 }), true).watched).toBe(false);
    expect(toEpisodeUI(e({}), false).watched).toBe(false);
    expect(toEpisodeUI(e({ watched: true }), false).watched).toBe(true);
  });
});

describe("the notification bell", () => {
  it("defaults by shelf, mirroring the backend", () => {
    expect(shelfNotifyDefault("watching")).toMatchObject({ mode: "all", label: "Watching" });
    expect(shelfNotifyDefault("watched").mode).toBe("seasons");
    expect(shelfNotifyDefault("want_to_watch")).toMatchObject({ mode: "seasons", extra: expect.stringMatching(/your services/) });
    expect(shelfNotifyDefault("stopped").mode).toBe("off");
    expect(shelfNotifyDefault(null)).toMatchObject({ mode: "off", label: "no shelf" });
  });
  it("an own choice beats the shelf", () => {
    expect(effectiveNotifyMode(null, "watching")).toBe("all");
    expect(effectiveNotifyMode("off", "watching")).toBe("off");
    expect(effectiveNotifyMode("all", "stopped")).toBe("all");
  });
});

describe("actions that wait for sign-in (?do=…)", () => {
  it("parses the verbs", () => {
    expect(parsePendingTv("ep.2.5")).toEqual({ verb: "ep", season: 2, episode: 5 });
    expect(parsePendingTv("season.3")).toEqual({ verb: "season", season: 3 });
    expect(parsePendingTv("rate-season.2.16")).toEqual({ verb: "rate-season", season: 2, rating: 16 });
    expect(parsePendingTv("rate-ep.2.5.16")).toEqual({ verb: "rate-ep", season: 2, episode: 5, rating: 16 });
    expect(parsePendingTv("review-ep.2.5")).toEqual({ verb: "review-ep", season: 2, episode: 5 });
    expect(parsePendingTv("review-season.3")).toEqual({ verb: "review-season", season: 3 });
    expect(parsePendingTv("notify.seasons")).toEqual({ verb: "notify", mode: "seasons" });
    expect(parsePendingTv("notify.default")).toEqual({ verb: "notify", mode: "default" });
  });
  it("refuses anything else (the URL is untrusted input)", () => {
    for (const bad of ["", null, undefined, "ep.2", "ep.x.5", "season.3.4", "rate-season.2.0", "rate-season.2.21", "rate-season.2", "notify.sometimes", "notify.all.1", "status.watched.1", "ep.2.5.6", "rate-ep.2.5", "rate-ep.2.5.0", "rate-ep.2.5.21", "review-ep.2", "review-season.2.1", "ep.-1.5", "ep.99999999999.1", "<script>"]) expect(parsePendingTv(bad as string)).toBeNull();
  });
});

describe("the notifications page", () => {
  it("links to the season the alert is about; arriving on a service opens the show", () => {
    expect(tvNotificationHref({ tmdbId: 5, type: "tv_new_episodes", payload: { season: 2 } })).toBe("/tv/5?season=2#seasons");
    expect(tvNotificationHref({ tmdbId: 5, type: "tv_season_announced", payload: { season: 3 } })).toBe("/tv/5?season=3#seasons");
    expect(tvNotificationHref({ tmdbId: 5, type: "tv_on_your_services", payload: { services: ["Netflix"] } })).toBe("/tv/5");
    expect(tvNotificationHref({ tmdbId: 5, type: "tv_season_premiere", payload: { season: 0 } })).toBe("/tv/5");
    expect(tvNotificationHref({ tmdbId: null, type: "tv_new_episodes", payload: { season: 2 } })).toBe("/tv");
  });
  it("sets the show name apart so it can be bold", () => {
    expect(splitShowName("Severance: new episode, S2 E5", "Severance")).toEqual(["Severance", ": new episode, S2 E5"]);
    expect(splitShowName("Severance is now on Netflix", "Severance")).toEqual(["Severance", " is now on Netflix"]);
    expect(splitShowName("Something else", "Severance")).toEqual(["", "Something else"]);
  });
});

describe("the bell's state reads at a glance", () => {
  it("off: no choice and nothing from the shelf (no shelf / Stopped) = outlined bell, 'Notify me'", () => {
    expect(bellState(null, null)).toEqual({ kind: "off", label: "Notify me", note: null });
    expect(bellState(null, "stopped")).toMatchObject({ kind: "off", label: "Notify me" });
    expect(bellState("off", null)).toMatchObject({ kind: "off", label: "Notify me" }); // nothing to mute without a shelf
    expect(bellState("off", "stopped")).toMatchObject({ kind: "off" });
  });
  it("on: an explicit choice = filled accent bell with its short label, on any shelf or none", () => {
    expect(bellState("all", null)).toEqual({ kind: "on", label: "Every release", note: null });
    expect(bellState("seasons", null)).toEqual({ kind: "on", label: "New seasons", note: null });
    expect(bellState("all", "watching")).toMatchObject({ kind: "on", label: "Every release" });
    expect(bellState("all", "stopped")).toMatchObject({ kind: "on" });
  });
  it("muted: Off on a shelved show whose shelf would alert", () => {
    expect(bellState("off", "watching")).toEqual({ kind: "muted", label: "Muted", note: null });
    expect(bellState("off", "want_to_watch")).toMatchObject({ kind: "muted" });
    expect(bellState("off", "watched")).toMatchObject({ kind: "muted" });
  });
  it("default: the shelf's own default, with the shelf named; nothing to say when the default is nothing", () => {
    expect(bellState(null, "watching")).toEqual({ kind: "default", label: "Every release", note: "default for Watching" });
    expect(bellState(null, "watched")).toEqual({ kind: "default", label: "New seasons", note: "default for Watched" });
    expect(bellState(null, "want_to_watch")).toEqual({ kind: "default", label: "New seasons", note: "default for Want to watch" });
  });
  it("the menu checks what is in force, tags what the shelf would give and offers the way back", () => {
    const m = bellMenu(null, "watching");
    expect(m.rows.map((r) => [r.mode, r.checked, r.tag])).toEqual([["all", true, "Default for Watching"], ["seasons", false, null], ["off", false, null]]);
    expect(m.follow).toBeNull();
    const own = bellMenu("off", "watching");
    expect(own.rows.map((r) => r.checked)).toEqual([false, false, true]);
    expect(own.follow).toBe("Use the shelf default · Every release");
    const none = bellMenu("seasons", null);
    expect(none.rows.map((r) => [r.checked, r.tag])).toEqual([[false, null], [true, null], [false, null]]);
    expect(none.follow).toBeNull(); // no shelf, nothing to follow
    expect(bellMenu(null, "stopped").rows[2]).toMatchObject({ checked: true, tag: "Default for Stopped watching" });
  });
});

describe("the episode's watched control", () => {
  it("unaired: no button, 'Airs Fri Dec 4' (or no date yet)", () => {
    expect(episodeControl({ aired: false, watched: false, airDate: "2026-12-04" }, TODAY)).toEqual({ kind: "unaired", text: "Airs Fri Dec 4" });
    expect(episodeControl({ aired: false, watched: false, airDate: null }, TODAY)).toEqual({ kind: "unaired", text: "Date to be announced" });
  });
  it("aired: Mark watched / Watched", () => {
    expect(episodeControl({ aired: true, watched: false, airDate: "2026-01-01" }, TODAY)).toEqual({ kind: "unwatched" });
    expect(episodeControl({ aired: true, watched: true, airDate: "2026-01-01" }, TODAY)).toEqual({ kind: "watched" });
  });
});

describe("reviews and ratings in the browser", () => {
  it("a count reads '2 friend reviews' when all are friends, else '3 reviews'", () => {
    expect(reviewCountText({ total: 2, friends: 2 })).toBe("2 friend reviews");
    expect(reviewCountText({ total: 1, friends: 1 })).toBe("1 friend review");
    expect(reviewCountText({ total: 3, friends: 1 })).toBe("3 reviews");
    expect(reviewCountText({ total: 1, friends: 0 })).toBe("1 review");
  });
  it("applyEpisodeTake changes one episode's own rating / review", () => {
    const t = tracking(data(), { 1: eps(1, 3) });
    const n = applyEpisodeTake(t, 1, 2, { rating: 14, review: "Great", reviewVisibility: "public" });
    expect(n.episodes[1][1]).toMatchObject({ rating: 14, review: "Great", reviewVisibility: "public" });
    expect(n.episodes[1][0].rating).toBeUndefined();
    expect(applyEpisodeTake(t, 2, 1, { rating: 3 })).toBe(t); // a season that isn't loaded: nothing to change
  });
  it("rating an episode in the browser also marks it watched (applyEpisode first), and the season counts follow", () => {
    const t = tracking(data({ seasons: [season(1, { aired: 3, total: 3 })] }), { 1: eps(1, 3) });
    const n = applyEpisodeTake(applyEpisode(t, { season: 1, episode: 2, watched: true }), 1, 2, { rating: 16 });
    expect(n.episodes[1][1]).toMatchObject({ watched: true, rating: 16 });
    expect(n.data.seasons[0].watched).toBe(1);
  });
  it("applySeasonTake sets the season's review; the server's answer (reconcile) keeps the reviews and friends' average the progress doesn't carry", () => {
    const t = applySeasonTake(tracking(data()), 2, { review: "Mid", reviewVisibility: "friends" });
    expect(t.data.seasons[1]).toMatchObject({ review: "Mid", reviewVisibility: "friends" });
    const withSocial = { ...t, data: { ...t.data, seasons: t.data.seasons.map((s) => (s.season === 1 ? { ...s, friendAvg: { stars: 4.2, count: 3 }, reviews: { total: 2, friends: 2 } } : s)) } };
    const r = reconcile(withSocial, data({ seasons: [season(1, { watched: 2 }), season(2, { watched: 1 })] }));
    expect(r.data.seasons[0]).toMatchObject({ watched: 2, friendAvg: { stars: 4.2, count: 3 }, reviews: { total: 2, friends: 2 } });
    expect(r.data.seasons[1]).toMatchObject({ watched: 1, review: "Mid" });
  });
});
