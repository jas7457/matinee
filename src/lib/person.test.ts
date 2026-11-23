import { describe, expect, it } from "vitest";
import {
  ageBetween,
  bioParagraphs,
  buildFilmography,
  defaultRole,
  hasRole,
  isAppearanceCharacter,
  isMakingOf,
  lifeText,
  MAX_ROWS,
  pickKnownFor,
  roleCounts,
  roleText,
  rowScore,
  selectRows,
  toRows,
  tracksDepartment,
  type FilmRow,
} from "./person";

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

  it("dedupes, hides adult/video/idless and crew jobs we don't list", () => {
    expect(f.map((e) => e.id)).toEqual([2, 8, 7, 6, 1, 3]);
  });
  it("sorts newest first with undated last", () => {
    expect(f.map((e) => e.releaseDate)).toEqual(["2026-05-01", "2013-01-01", "2012-01-01", "2010-07-16", "1999-03-31", null]);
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

const film = (id: number, o: Partial<Parameters<typeof buildFilmography>[0] extends (infer C)[] | undefined ? C : never> = {}) => ({ id, title: `M${id}`, release_date: "2020-01-01", ...o });

describe("roles", () => {
  const g = buildFilmography(
    [
      film(1, { character: "Neo", vote_count: 900, order: 0 }),
      film(2, { character: "Cooper", vote_count: 500, order: 1 }),
      film(3, { character: "Self", vote_count: 50 }),
    ],
    [
      film(2, { job: "Director" }),
      film(4, { job: "Executive Producer" }),
      film(5, { job: "Producer" }),
      film(6, { job: "Screenplay" }),
      film(7, { job: "Costume Design" }),
    ],
  );
  it("assigns acting / directing / writing / producing per movie", () => {
    const r = (id: number) => g.find((e) => e.id === id)!.roles;
    expect(r(1)).toEqual(["Acting"]);
    expect(r(2)).toEqual(["Acting", "Directing"]);
    expect(r(4)).toEqual(["Producing"]);
    expect(r(6)).toEqual(["Writing"]);
    expect(g.find((e) => e.id === 4)!.jobs).toEqual(["Producer"]);
    expect(g.some((e) => e.id === 7)).toBe(false);
  });
  it("counts per chip without appearances, and offers only roles that apply", () => {
    expect(roleCounts(g)).toEqual([
      { role: "Acting", count: 2 },
      { role: "Directing", count: 1 },
      { role: "Writing", count: 1 },
      { role: "Producing", count: 2 },
    ]);
    expect(roleCounts(g.filter((e) => e.roles.includes("Acting")))).toEqual([
      { role: "Acting", count: 2 },
      { role: "Directing", count: 1 },
    ]);
    expect(roleCounts([])).toEqual([]);
  });
  it("only-appearance actors still get the Acting chip (count 0)", () => {
    const a = buildFilmography([film(1, { character: "Self" })], []);
    expect(roleCounts(a)).toEqual([{ role: "Acting", count: 0 }]);
  });
  it("defaults to the TMDB department when there are credits in it, else the biggest role", () => {
    const counts = roleCounts(g);
    expect(defaultRole("Directing", counts)).toBe("Directing");
    expect(defaultRole("Acting", counts)).toBe("Acting");
    expect(defaultRole("Camera", counts)).toBe("Acting");
    expect(defaultRole(null, [{ role: "Writing", count: 3 }, { role: "Producing", count: 5 }])).toBe("Producing");
    expect(defaultRole("Directing", [{ role: "Acting", count: 4 }])).toBe("Acting");
    expect(defaultRole("Acting", [])).toBeNull();
  });
  it("knows which departments the filmography lists", () => {
    expect(tracksDepartment("Acting")).toBe(true);
    expect(tracksDepartment("Production")).toBe(true);
    expect(tracksDepartment("Sound")).toBe(false);
    expect(tracksDepartment("constructor")).toBe(false);
    expect(tracksDepartment(null)).toBe(false);
  });
});

describe("appearance detection", () => {
  it("flags Self / Himself / Herself / archive footage, keeps narrators, uncredited and real roles", () => {
    for (const c of ["Self", "Himself", "Herself", "Self - Host", "Self (archive footage)", "Himself (archive footage)", "Archive Footage", "Themselves", "self"]) expect(isAppearanceCharacter(c)).toBe(true);
    for (const c of ["Narrator", "Self - Narrator", "Himself (narrator)", "Cooper", "Cooper (uncredited)", "Mal (voice)", "Selfridge", ""]) expect(isAppearanceCharacter(c)).toBe(false);
  });
  it("spots making-of titles", () => {
    expect(isMakingOf("The Making of Jaws")).toBe(true);
    expect(isMakingOf("Behind the Scenes: Dune")).toBe(true);
    expect(isMakingOf("Making Waves")).toBe(false);
    expect(isMakingOf("Dunkirk")).toBe(false);
  });
  const g = buildFilmography(
    [
      film(1, { character: "Self" }),
      film(2, { character: "Self (archive footage)" }),
      film(3, { character: "Narrator", genre_ids: [99] }),
      film(4, { character: "Cooper (uncredited)" }),
      film(5, { character: "", genre_ids: [99] }),
      film(6, { character: "", genre_ids: [18] }),
      film(7, { title: "The Making of Tenet", character: "" }),
      film(8, { character: "Self" }),
      film(9, { character: "Self", genre_ids: [99] }),
    ],
    [film(8, { job: "Director" }), film(9, { job: "Producer" })],
  );
  const a = (id: number) => g.find((e) => e.id === id)!.appearance;
  it("marks acting-only Self / archive / documentary-without-character credits", () => {
    expect([1, 2, 5, 7].map(a)).toEqual([true, true, true, true]);
  });
  it("keeps narrators, uncredited roles, plain unnamed credits and anything with a crew job", () => {
    expect([3, 4, 6, 8, 9].map(a)).toEqual([false, false, false, false, false]);
  });
});

describe("filmography list (rows, filter, sort)", () => {
  const TODAY = "2026-06-01";
  const g = buildFilmography(
    [
      film(1, { release_date: "2010-01-01", character: "A", vote_count: 100, order: 0 }),
      film(2, { release_date: "2015-01-01", character: "B", vote_count: 300, order: 20 }),
      film(3, { release_date: "2026-12-25", character: "C", vote_count: 0 }),
      film(4, { release_date: "", character: "D" }),
      film(5, { release_date: "2026-07-01", character: "E" }),
      film(6, { release_date: "2012-01-01", character: "Self", vote_count: 999 }),
      film(7, { release_date: "2018-01-01", character: "G", vote_count: 700, order: 2 }),
    ],
    [film(7, { release_date: "2018-01-01", job: "Director" }), film(8, { release_date: "2000-01-01", job: "Director", vote_count: 5 })],
  );
  const rows = toRows(g);
  const ids = (rs: FilmRow[]) => rs.map((r) => r.id);

  it("packs roles into a bitmask", () => {
    expect(hasRole(rows.find((r) => r.id === 7)!.roles, "Directing")).toBe(true);
    expect(hasRole(rows.find((r) => r.id === 7)!.roles, "Writing")).toBe(false);
  });
  it("Acting, newest: upcoming first (soonest, undated last), then released newest first; appearances hidden", () => {
    const v = selectRows(rows, { role: "Acting", sort: "newest", appearances: false, today: TODAY });
    expect(ids(v.upcoming)).toEqual([5, 3, 4]);
    expect(ids(v.released)).toEqual([7, 2, 1]);
    expect(v.appearances).toBe(1);
  });
  it("shows appearances when asked (Acting only)", () => {
    expect(ids(selectRows(rows, { role: "Acting", sort: "newest", appearances: true, today: TODAY }).released)).toEqual([7, 2, 6, 1]);
    expect(ids(selectRows(rows, { role: "Directing", sort: "newest", appearances: true, today: TODAY }).released)).toEqual([7, 8]);
  });
  it("most popular is one list by votes", () => {
    const v = selectRows(rows, { role: "Acting", sort: "popular", appearances: false, today: TODAY });
    expect(v.upcoming).toEqual([]);
    expect(ids(v.released)).toEqual([7, 2, 1, 3, 4, 5]);
  });
  it("trims the payload: appearances and the least-voted go first, a cap is respected", () => {
    const many = buildFilmography(
      Array.from({ length: 30 }, (_, i) => film(i + 1, { character: i < 5 ? "Self" : `R${i}`, vote_count: i })),
      [],
    );
    const t = toRows(many, new Map(), 10);
    expect(t).toHaveLength(10);
    expect(t.some((r) => r.app)).toBe(false);
    expect(Math.min(...t.map((r) => r.votes))).toBe(20);
    expect(toRows(many)).toHaveLength(30);
    expect(MAX_ROWS).toBeGreaterThanOrEqual(200);
  });
  it("ships compact rows: no empty keys, long titles and lines cut, scores only when given", () => {
    const [r] = toRows(buildFilmography([film(1, { title: "T".repeat(300), character: "C".repeat(300) })], []), new Map([[1, { rt: 91 }]]));
    expect(r.title).toHaveLength(120);
    expect(r.line!.length).toBeLessThanOrEqual(90);
    expect(r.rt).toBe(91);
    expect(Object.keys(r).sort()).toEqual(["date", "id", "line", "poster", "roles", "rt", "title", "votes"]);
  });
  it("scores count only above the viewer's minimums", () => {
    const t = { minCritics: 20, minVotes: 1000 };
    expect(rowScore({ rtCritic: 90, rtCriticCount: 50, imdbRating: 8.14, imdbVotes: 5000 }, t)).toEqual({ rt: 90, imdb: 8.1 });
    expect(rowScore({ rtCritic: 90, rtCriticCount: 5, imdbRating: 8, imdbVotes: 10 }, t)).toEqual({});
    expect(rowScore({ rtCritic: null, rtCriticCount: null, imdbRating: null, imdbVotes: null }, t)).toEqual({});
  });
});

describe("Known for", () => {
  const TODAY = "2026-06-01";
  const big = Array.from({ length: 12 }, (_, i) => film(100 + i, { character: `R${i}`, vote_count: 1000 - i * 10, order: i, poster_path: "/p.jpg" }));
  const g = buildFilmography(
    [
      ...big,
      film(1, { character: "Cameo", vote_count: 99999, order: 40, poster_path: "/p.jpg" }),
      film(2, { character: "Self", vote_count: 80000, poster_path: "/p.jpg" }),
      film(3, { character: "Future", release_date: "2027-01-01", vote_count: 5, order: 0, poster_path: "/p.jpg" }),
      film(4, { character: "No poster", vote_count: 5000, order: 0 }),
    ],
    [film(200, { job: "Director", vote_count: 10, poster_path: "/p.jpg" }), film(201, { job: "Director", vote_count: 20, poster_path: "/p.jpg" })],
  );
  it("an actor: top-billed credits by votes, no cameo, appearance, unreleased or posterless", () => {
    const k = pickKnownFor(g, "Acting", TODAY);
    expect(k.map((e) => e.id)).toEqual([100, 101, 102, 103, 104, 105, 106, 107]);
  });
  it("a director: their directing credits", () => {
    expect(pickKnownFor(g, "Directing", TODAY).map((e) => e.id)).toEqual([201, 200]);
  });
  it("few top-billed credits: falls back to every acting credit", () => {
    const few = buildFilmography([film(1, { character: "A", vote_count: 10, order: 0, poster_path: "/p" }), film(2, { character: "B", vote_count: 90, order: 30, poster_path: "/p" })], []);
    expect(pickKnownFor(few, "Acting", TODAY).map((e) => e.id)).toEqual([2, 1]);
  });
  it("nothing for an empty filmography", () => {
    expect(pickKnownFor([], "Acting", TODAY)).toEqual([]);
  });
});
