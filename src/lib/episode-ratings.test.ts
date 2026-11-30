import { describe, expect, it } from "vitest";
import { episodeImdbUrl, fmtImdb, seasonImdbAverage } from "./episode-ratings";

const today = "2026-06-15";
const ep = (airDate: string | null, imdbRating: number | null) => ({ airDate, imdbRating });

describe("seasonImdbAverage", () => {
  it("the mean of the rated episodes, one decimal", () => {
    expect(seasonImdbAverage([ep("2026-01-01", 8.7), ep("2026-01-08", 8.4), ep("2026-01-15", 9.1)], today)).toBe(8.7);
    expect(seasonImdbAverage([ep("2026-01-01", 8), ep("2026-01-08", 9)], today)).toBe(8.5);
    expect(seasonImdbAverage([ep("2026-01-01", 7.0), ep("2026-01-08", 7.1), ep("2026-01-15", 7.1)], today)).toBe(7.1);
  });
  it("needs at least half of the aired episodes rated", () => {
    const eps = [ep("2026-01-01", 8), ep("2026-01-08", null), ep("2026-01-15", null), ep("2026-01-22", null)];
    expect(seasonImdbAverage(eps, today)).toBeNull(); // 1 of 4
    expect(seasonImdbAverage([ep("2026-01-01", 8), ep("2026-01-08", 9), ep("2026-01-15", null), ep("2026-01-22", null)], today)).toBe(8.5); // 2 of 4
  });
  it("unaired episodes don't count against it; nothing rated or nothing aired is null", () => {
    expect(seasonImdbAverage([ep("2026-01-01", 8), ep("2026-12-01", null), ep("2026-12-08", null)], today)).toBe(8);
    expect(seasonImdbAverage([ep("2026-01-01", null)], today)).toBeNull();
    expect(seasonImdbAverage([ep("2026-12-01", null)], today)).toBeNull();
    expect(seasonImdbAverage([], today)).toBeNull();
    expect(seasonImdbAverage([ep(null, 8)], today)).toBeNull();
  });
});

describe("formatting and links", () => {
  it("always one decimal", () => {
    expect(fmtImdb(8)).toBe("8.0");
    expect(fmtImdb(8.44)).toBe("8.4");
  });
  it("the episode link is the IMDb title page, only for a valid id", () => {
    expect(episodeImdbUrl("tt11280794")).toBe("https://www.imdb.com/title/tt11280794/");
    for (const bad of [null, undefined, "", "11280794", "tt1", "javascript:alert(1)", "tt1234567/../x", "//evil.com"]) expect(episodeImdbUrl(bad), String(bad)).toBeNull();
  });
});
