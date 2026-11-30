import { describe, expect, it } from "vitest";
import { addDays } from "../lib/format";
import { pickSeasons, ratingsIntervalDays, seasonDue, type SeasonCandidate } from "./omdb-logic";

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
  it("ties are stable (show, season) and the list is cut at the limit", () => {
    const cs = [cand({ showId: 2, season: 2 }), cand({ showId: 2, season: 1 }), cand({ showId: 1, season: 3 })];
    expect(pickSeasons(cs, today, now, 10).map((x) => [x.showId, x.season])).toEqual([[1, 3], [2, 1], [2, 2]]);
    expect(pickSeasons(cs, today, now, 2)).toHaveLength(2);
    expect(pickSeasons(cs, today, now, 0)).toEqual([]);
  });
});
