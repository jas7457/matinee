import { describe, expect, it } from "vitest";
import { ageBetween, bioParagraphs, buildFilmography, lifeText, roleText } from "./person";

describe("buildFilmography", () => {
  const cast = [
    { id: 1, title: "Old", release_date: "1999-03-31", character: "Neo", popularity: 5 },
    { id: 2, title: "New", release_date: "2026-05-01", character: "Cooper", popularity: 50 },
    { id: 3, title: "Undated", release_date: "", character: "X", popularity: 1 },
    { id: 4, title: "Adult", release_date: "2020-01-01", adult: true, character: "Y" },
    { id: 5, title: "Making of", release_date: "2021-01-01", video: true, character: "Self" },
    { id: 2, title: "New", release_date: "2026-05-01", character: "Cooper", popularity: 50 }, // exact duplicate
    { id: 6, title: "Two roles", release_date: "2010-07-16", character: "A", popularity: 9 },
    { id: 6, title: "Two roles", release_date: "2010-07-16", character: "B", popularity: 9 },
    { title: "No id", release_date: "2010-01-01" },
  ];
  const crew = [
    { id: 2, title: "New", release_date: "2026-05-01", job: "Writer", popularity: 50 },
    { id: 2, title: "New", release_date: "2026-05-01", job: "Director", popularity: 50 },
    { id: 2, title: "New", release_date: "2026-05-01", job: "Screenplay", popularity: 50 },
    { id: 7, title: "Directed only", release_date: "2012-01-01", job: "Director", popularity: 3 },
    { id: 8, title: "Produced", release_date: "2013-01-01", job: "Producer" },
    { id: 9, title: "Hidden", release_date: "2013-01-01", job: "Director", adult: true },
  ];
  const f = buildFilmography(cast, crew);

  it("dedupes, hides adult/video/idless and non-writing/directing crew", () => {
    expect(f.map((e) => e.id)).toEqual([2, 7, 6, 1, 3]);
  });
  it("sorts newest first with undated last", () => {
    expect(f.map((e) => e.releaseDate)).toEqual(["2026-05-01", "2012-01-01", "2010-07-16", "1999-03-31", null]);
  });
  it("merges roles and jobs (Director before Writer, writing credits folded)", () => {
    const e = f.find((x) => x.id === 2)!;
    expect(e.characters).toEqual(["Cooper"]);
    expect(e.jobs).toEqual(["Director", "Writer"]);
    expect(roleText(e)).toBe("Cooper · Director, Writer");
    expect(roleText(f.find((x) => x.id === 6)!)).toBe("A / B");
    expect(roleText(f.find((x) => x.id === 7)!)).toBe("Director");
  });
  it("breaks ties on a date by popularity, and orders undated by popularity", () => {
    const g = buildFilmography(
      [
        { id: 1, title: "B", release_date: "2020-01-01", popularity: 1 },
        { id: 2, title: "A", release_date: "2020-01-01", popularity: 9 },
        { id: 3, title: "U1", popularity: 1 },
        { id: 4, title: "U2", popularity: 8 },
      ],
      [],
    );
    expect(g.map((e) => e.id)).toEqual([2, 1, 4, 3]);
  });
  it("drops 'Self …' roles that only repeat a directing or writing credit", () => {
    const g = buildFilmography(
      [
        { id: 1, title: "Making of", release_date: "2023-01-01", character: "Self - Director / Writer" },
        { id: 2, title: "Talk", release_date: "2022-01-01", character: "Self" },
      ],
      [{ id: 1, title: "Making of", release_date: "2023-01-01", job: "Director" }],
    );
    expect(roleText(g[0])).toBe("Director");
    expect(roleText(g[1])).toBe("Self");
  });
  it("copes with missing lists", () => {
    expect(buildFilmography(undefined, undefined)).toEqual([]);
  });
});

describe("ages and dates", () => {
  it("counts whole years", () => {
    expect(ageBetween("1970-07-30", "2026-07-29")).toBe(55);
    expect(ageBetween("1970-07-30", "2026-07-30")).toBe(56);
    expect(ageBetween("bad", "2026-07-30")).toBeNull();
    expect(ageBetween("2030-01-01", "2026-07-30")).toBeNull();
  });
  it("describes the living and the dead", () => {
    expect(lifeText("1996-09-01", null, "2026-11-23")).toBe("Sep 1, 1996 · age 30");
    expect(lifeText("1930-03-31", "2020-01-05", "2026-11-23")).toBe("Mar 31, 1930 – Jan 5, 2020 · aged 89");
    expect(lifeText(null, null, "2026-11-23")).toBeNull();
    expect(lifeText("", null, "2026-11-23")).toBeNull();
  });
  it("splits a biography into paragraphs", () => {
    expect(bioParagraphs("One.\n\nTwo.\r\n\r\n  Three. ")).toEqual(["One.", "Two.", "Three."]);
    expect(bioParagraphs("")).toEqual([]);
    expect(bioParagraphs(null)).toEqual([]);
  });
});
