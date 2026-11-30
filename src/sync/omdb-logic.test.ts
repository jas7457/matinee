import { describe, expect, it } from "vitest";
import { addDays } from "../lib/format";
import type { OmdbEpisode } from "../lib/omdb";
import { matchSeason, normalizeTitle, pickSeasons, ratingsIntervalDays, seasonDue, stampForRetry, type SeasonCandidate, type TmdbEpisodeLite } from "./omdb-logic";

const today = "2026-06-15";
const now = new Date("2026-06-15T15:17:00Z");
const day = (n: number) => addDays(today, n);
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
const cand = (o: Partial<SeasonCandidate> = {}): SeasonCandidate => ({ showId: 1, imdbId: "tt1234567", season: 1, tracked: false, latestAired: day(-3), fetchedAt: null, ...o });

describe("ratingsIntervalDays", () => {
  it("by the age of the latest aired episode: ≤14 days daily, ≤ ~3 months weekly, older every 90 days", () => {
    expect(ratingsIntervalDays(day(0), today)).toBe(1);
    expect(ratingsIntervalDays(day(-14), today)).toBe(1);
    expect(ratingsIntervalDays(day(-15), today)).toBe(7);
    expect(ratingsIntervalDays(day(-92), today)).toBe(7);
    expect(ratingsIntervalDays(day(-93), today)).toBe(90);
    expect(ratingsIntervalDays(day(-2000), today)).toBe(90);
  });
  it("nothing aired (no date, or only ahead) → never", () => {
    expect(ratingsIntervalDays(null, today)).toBeNull();
    expect(ratingsIntervalDays(day(1), today)).toBeNull();
  });
});

describe("seasonDue", () => {
  it("never read → due (when something aired); specials and unaired seasons never", () => {
    expect(seasonDue(cand(), today, now)).toBe(true);
    expect(seasonDue(cand({ latestAired: day(-400) }), today, now)).toBe(true);
    expect(seasonDue(cand({ season: 0 }), today, now)).toBe(false);
    expect(seasonDue(cand({ latestAired: null }), today, now)).toBe(false);
  });
  it("a fresh season is due the next day, not the same day (three runs a day read it once)", () => {
    expect(seasonDue(cand({ fetchedAt: ago(0.3) }), today, now)).toBe(false);
    expect(seasonDue(cand({ fetchedAt: ago(0.7) }), today, now)).toBe(false);
    expect(seasonDue(cand({ fetchedAt: ago(1) }), today, now)).toBe(true);
  });
  it("a recent season is weekly, an old one every 90 days", () => {
    const recent = { latestAired: day(-40) };
    expect(seasonDue(cand({ ...recent, fetchedAt: ago(5) }), today, now)).toBe(false);
    expect(seasonDue(cand({ ...recent, fetchedAt: ago(7) }), today, now)).toBe(true);
    const old = { latestAired: day(-400) };
    expect(seasonDue(cand({ ...old, fetchedAt: ago(60) }), today, now)).toBe(false);
    expect(seasonDue(cand({ ...old, fetchedAt: ago(90) }), today, now)).toBe(true);
  });
});

describe("pickSeasons", () => {
  it("tracked shows first, then never-read, then the most overdue; not-due seasons are left out", () => {
    const a = cand({ showId: 1, tracked: false, fetchedAt: null });
    const b = cand({ showId: 2, tracked: true, fetchedAt: ago(3) });
    const c = cand({ showId: 3, tracked: true, fetchedAt: null });
    const d = cand({ showId: 4, tracked: false, fetchedAt: ago(10) });
    const e = cand({ showId: 5, tracked: false, fetchedAt: ago(2) });
    const notDue = cand({ showId: 6, tracked: true, fetchedAt: ago(0.1) });
    expect(pickSeasons([a, b, c, d, e, notDue], today, now, 10).map((x) => x.showId)).toEqual([3, 2, 1, 4, 5]);
  });
  it("seasons due daily (airing now) come before never-read old ones; tracked still first", () => {
    const oldNever = cand({ showId: 1, latestAired: day(-400), fetchedAt: null });
    const airingRefresh = cand({ showId: 2, latestAired: day(-1), fetchedAt: ago(2) });
    const weeklyNever = cand({ showId: 3, latestAired: day(-40), fetchedAt: null });
    const airingNever = cand({ showId: 4, latestAired: day(-2), fetchedAt: null });
    const trackedOld = cand({ showId: 5, tracked: true, latestAired: day(-400), fetchedAt: null });
    expect(pickSeasons([oldNever, airingRefresh, weeklyNever, airingNever, trackedOld], today, now, 10).map((x) => x.showId)).toEqual([5, 4, 2, 1, 3]);
  });
  it("ties are stable (show, season) and the list is cut at the limit", () => {
    const cs = [cand({ showId: 2, season: 2 }), cand({ showId: 2, season: 1 }), cand({ showId: 1, season: 3 })];
    expect(pickSeasons(cs, today, now, 10).map((x) => [x.showId, x.season])).toEqual([[1, 3], [2, 1], [2, 2]]);
    expect(pickSeasons(cs, today, now, 2)).toHaveLength(2);
    expect(pickSeasons(cs, today, now, 0)).toEqual([]);
  });
});

describe("stampForRetry", () => {
  it("the stamp that makes the season due in about N days, whatever its cadence", () => {
    const due = (every: number, wait: number) => {
      const at = stampForRetry(now, every, wait);
      return (at.getTime() + every * 86_400_000 - now.getTime()) / 86_400_000;
    };
    expect(due(1, 1)).toBe(1);
    expect(due(90, 1)).toBe(1);
    expect(due(7, 30)).toBe(30);
    expect(due(90, 30)).toBe(30);
    expect(stampForRetry(now, null, 30).getTime()).toBe(now.getTime());
  });
});

describe("normalizeTitle", () => {
  it("NFKD, lower case, no punctuation or leading article; Part numbers kept", () => {
    expect(normalizeTitle("The Café  —  Don’t Stop!")).toBe("cafe dont stop");
    expect(normalizeTitle("An Honest Mistake")).toBe("honest mistake");
    expect(normalizeTitle("A")).toBe("a");
    expect(normalizeTitle("Finale (1)")).toBe("finale 1");
    expect(normalizeTitle("Finale, Part 2")).toBe("finale part 2");
    expect(normalizeTitle("Fish & Chips")).toBe("fish and chips");
    expect(normalizeTitle(null)).toBe("");
  });
});

// ---- matchSeason ----------------------------------------------------------------------------------------------------------------------
const T = (episode: number, name: string | null, airDate: string | null): TmdbEpisodeLite => ({ episode, name, airDate });
const O = (episode: number | null, title: string | null, released: string | null, rating: number | null = 8): OmdbEpisode => ({ episode, title, released, rating, imdbId: null });
/** "tmdb→omdb(pass)" strings, easy to compare. */
const pairs = (t: TmdbEpisodeLite[], o: OmdbEpisode[]) => matchSeason(t, o, today).map((m) => `${m.tmdb}→${m.omdb.episode}(${m.pass})`);

describe("matchSeason", () => {
  it("a clean weekly show matches by date", () => {
    const t = [T(1, "Pilot", "2025-01-10"), T(2, "Second", "2025-01-17"), T(3, "Third", "2025-01-24")];
    const o = [O(1, "Pilot", "2025-01-10"), O(2, "Second", "2025-01-17"), O(3, "Third", "2025-01-24")];
    expect(pairs(t, o)).toEqual(["1→1(1)", "2→2(1)", "3→3(1)"]);
  });

  it("SpongeBob S1: 20 combined IMDb entries vs 41 TMDB segments → nothing is matched (no rating beats a wrong one)", () => {
    const segs = Array.from({ length: 41 }, (_, i) => T(i + 1, `Segment ${i + 1}`, `1999-05-${String(1 + Math.floor(i / 3)).padStart(2, "0")}`)); // three segments a day, 14 days
    const combined = Array.from({ length: 20 }, (_, i) => O(i + 1, `Segment ${3 * i + 1}/Segment ${3 * i + 2}/Segment ${3 * i + 3}`, `1999-05-${String(1 + i).padStart(2, "0")}`));
    expect(pairs(segs, combined)).toEqual([]);
    // even when a date is unique on both sides, a "/" title never lands on a single segment
    expect(pairs([T(1, "Help Wanted", "1999-05-01")], [O(1, "Help Wanted/Reef Blower/Tea at the Treedome", "1999-05-01")])).toEqual([]);
    expect(pairs([T(1, "Help Wanted", "1999-05-01")], [O(1, "Help Wanted/Reef Blower", "1999-05-02")])).toEqual([]);
    // …but two combined entries on both sides are fine
    expect(pairs([T(1, "Help Wanted/Reef Blower", "1999-05-01")], [O(1, "Help Wanted/Reef Blower", "1999-05-01")])).toEqual(["1→1(1)"]);
  });

  it("a Netflix drop: the whole season on one date, IMDb placeholder titles → matched by number (pass 4)", () => {
    const t = Array.from({ length: 8 }, (_, i) => T(i + 1, `Real title ${i + 1}`, "2025-03-06"));
    const o = Array.from({ length: 8 }, (_, i) => O(i + 1, `Episode #1.${i + 1}`, "2025-03-06"));
    expect(pairs(t, o)).toEqual(t.map((_, i) => `${i + 1}→${i + 1}(4)`));
    // IMDb dates missing: still the same number of aired episodes
    expect(pairs(t, o.map((e) => ({ ...e, released: null })))).toEqual(t.map((_, i) => `${i + 1}→${i + 1}(4)`));
    // The Witness: IMDb has no date (and no rating) for E1 and the same day for the rest
    const witness = [O(1, "Episode #1.1", null, null), O(2, "Episode #1.2", "2025-03-06", 6.6), O(3, "Episode #1.3", "2025-03-06", 6.9)];
    expect(pairs(t.slice(0, 3), witness)).toEqual(["1→1(4)", "2→2(4)", "3→3(4)"]);
    // a day off (time zone): fine
    expect(pairs(t, o.map((e) => ({ ...e, released: "2025-03-07" })))).toHaveLength(8);
  });

  it("a Netflix drop is NOT matched by number when the counts differ, a date is far off, or numbering is shifted", () => {
    const t = Array.from({ length: 8 }, (_, i) => T(i + 1, `Real ${i + 1}`, "2025-03-06"));
    const o = (n: number, d = "2025-03-06") => Array.from({ length: n }, (_, i) => O(i + 1, `Episode #1.${i + 1}`, d));
    expect(pairs(t, o(9))).toEqual([]); // 9 vs 8 aired
    expect(pairs(t, o(8, "2025-03-20"))).toEqual([]); // dates far apart
    // Cunk on Cinema: IMDb dated all three on one day, TMDB weekly → the dates disagree by days, no rating rather than a guess
    expect(pairs([T(1, "Episode 1", "2025-11-12"), T(2, "Episode 2", "2025-11-19"), T(3, "Episode 3", "2025-11-26")], [O(1, "Episode #1.1", "2025-11-15"), O(2, "Real", "2025-11-15"), O(3, "Episode #1.3", "2025-11-15")])).toEqual([]);
    // one pair found by title with a different number → the numbering can't be trusted for the rest
    const shifted = o(8);
    shifted[2] = O(3, "Real 5", "2025-03-06");
    expect(pairs(t, shifted)).toEqual(["5→3(3)"]);
  });

  it("numbering shifted by one (IMDb counts a special): matched by date, so ratings land on the right episodes", () => {
    const t = [T(1, "A", "2025-02-01"), T(2, "B", "2025-02-08"), T(3, "C", "2025-02-15")];
    const o = [O(1, "Preview special", "2025-01-25"), O(2, "A", "2025-02-01"), O(3, "B", "2025-02-08"), O(4, "C", "2025-02-15")];
    expect(pairs(t, o)).toEqual(["1→2(1)", "2→3(1)", "3→4(1)"]);
  });

  it("time zones: ±1 day matches when unambiguous (pass 2), and titles break ties", () => {
    const t = [T(1, "A", "2025-02-01"), T(2, "B", "2025-02-08"), T(3, "C", "2025-02-15")];
    const o = [O(1, "A", "2025-02-02"), O(2, "B", "2025-02-07"), O(3, "C", "2025-02-15")];
    expect(pairs(t, o)).toEqual(["1→1(2)", "2→2(2)", "3→3(1)"]);
    // two TMDB episodes near one IMDb entry → ambiguous by date, but the titles are known (pass 3)
    expect(pairs([T(1, "A", "2025-02-01"), T(2, "B", "2025-02-02")], [O(1, "B", "2025-02-02"), O(2, "A", "2025-02-03")])).toEqual(["1→2(3)", "2→1(1)"]);
  });

  it("a merged two-parter: IMDb has one entry, TMDB two on the same date → the entry is skipped, the others match", () => {
    const t = [T(1, "A", "2025-02-01"), T(2, "B", "2025-02-08"), T(3, "Finale (1)", "2025-02-15"), T(4, "Finale (2)", "2025-02-15")];
    const o = [O(1, "A", "2025-02-01"), O(2, "B", "2025-02-08"), O(3, "Finale", "2025-02-15")];
    expect(pairs(t, o)).toEqual(["1→1(1)", "2→2(1)"]);
    // and the other way round: TMDB merged, IMDb split
    expect(pairs([T(1, "A", "2025-02-01"), T(2, "Finale", "2025-02-15")], [O(1, "A", "2025-02-01"), O(2, "Finale (1)", "2025-02-15"), O(3, "Finale (2)", "2025-02-15")])).toEqual(["1→1(1)"]);
  });

  it("a daily show with ±1 dates: ambiguity → skip", () => {
    const t = [T(1, "Mon", "2025-02-03"), T(2, "Wed", "2025-02-05")];
    const o = [O(1, "Show 2/4", "2025-02-04"), O(2, "Show 2/6", "2025-02-06")];
    // IMDb 02-04 is within a day of 02-03 and 02-05: two candidates → neither matched
    expect(pairs(t, o)).toEqual([]);
    expect(pairs([T(1, "x", "2025-02-03"), T(2, "y", "2025-02-04")], [O(1, "p", "2025-02-03"), O(2, "q", "2025-02-05")])).toEqual(["1→1(1)", "2→2(2)"]); // exact first; what is left is one candidate each, a day apart
  });

  it("a wrong IMDb id (a different show) → 0 matches", () => {
    const t = [T(1, "Pilot", "2025-01-10"), T(2, "Second", "2025-01-17")];
    const o = [O(1, "Other pilot", "2011-04-17"), O(2, "Other second", "2011-04-24"), O(3, "Other third", "2011-05-01")];
    expect(pairs(t, o)).toEqual([]);
  });

  it("title matching ignores case, accents, punctuation and a leading article; placeholders and repeated titles are no evidence", () => {
    const t = [T(1, "The Café Scene", null), T(2, "Part 1", null), T(3, "Part 2", null), T(4, "Episode 4", null)];
    const o = [O(7, "Cafe scene!", null), O(8, "part 1", null), O(9, "Part 2", null), O(10, "Episode #1.4", null)];
    expect(pairs(t, o)).toEqual(["1→7(3)", "2→8(3)", "3→9(3)"]);
    expect(pairs([T(1, "Same", null), T(2, "Same", null)], [O(1, "Same", null)])).toEqual([]);
  });

  it("an IMDb entry is never used twice", () => {
    const t = [T(1, "A", "2025-02-01"), T(2, "A", "2025-02-02")];
    expect(pairs(t, [O(1, "A", "2025-02-01")]).length).toBeLessThanOrEqual(1);
  });

  it("empty sides match nothing", () => {
    expect(pairs([], [O(1, "A", "2025-02-01")])).toEqual([]);
    expect(pairs([T(1, "A", "2025-02-01")], [])).toEqual([]);
  });
});
