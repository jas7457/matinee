import { describe, expect, it } from "vitest";
import {
  buildFilmography,
  episodesText,
  isMeaningfulTv,
  parsePersonMedia,
  pickKnownFor,
  rankWeight,
  roleText,
  rowRoleCounts,
  selectRows,
  toRows,
  tvProminence,
  type RawMovieCredit,
} from "./person";
import { mergeTonight, pickTonightShows, tonightShowIds } from "./person-watch";

const today = "2026-06-01";
const tv = (id: number, o: RawMovieCredit = {}): RawMovieCredit => ({ id, media_type: "tv", name: `S${id}`, first_air_date: "2020-01-01", poster_path: "/p.jpg", vote_count: 1000, episode_count: 20, character: "Hero", genre_ids: [18], ...o });
const movie = (id: number, o: RawMovieCredit = {}): RawMovieCredit => ({ id, media_type: "movie", title: `M${id}`, release_date: "2015-01-01", poster_path: "/p.jpg", vote_count: 5000, order: 0, character: "Lead", ...o });

describe("TV credits in the filmography", () => {
  it("keeps a movie and a show with the same id apart, and shows use name / first air date", () => {
    const f = buildFilmography([movie(7), tv(7, { first_air_date: "2022-02-17" })], []);
    expect(f.map((e) => [e.media, e.id, e.title, e.releaseDate])).toEqual([
      ["tv", 7, "S7", "2022-02-17"],
      ["movie", 7, "M7", "2015-01-01"],
    ]);
  });
  it("adds up the episodes of several characters in one show and takes the largest crew count", () => {
    const f = buildFilmography([tv(1, { character: "Self", episode_count: 2 }), tv(1, { character: "Self - Guest", episode_count: 3 })], [{ id: 2, media_type: "tv", name: "X", first_air_date: "2020-01-01", job: "Executive Producer", episode_count: 10 }, { id: 2, media_type: "tv", name: "X", first_air_date: "2020-01-01", job: "Writer", episode_count: 4 }]);
    expect(f.find((e) => e.id === 1)!.episodes).toBe(5);
    expect(f.find((e) => e.id === 2)!.episodes).toBe(10);
    expect(f.find((e) => e.id === 2)!.jobs).toEqual(["Writer", "Producer"]);
  });
  it("counts a character listed twice once (largest count) but different characters together", () => {
    const f = buildFilmography([tv(1, { character: "Ben", episode_count: 2 }), tv(1, { character: "Ben", episode_count: 5 }), tv(1, { character: "Twin", episode_count: 3 })], []);
    expect(f[0].episodes).toBe(8);
  });
  it("lists creators (Writing) before directors and producers; movies' episodes stay null", () => {
    const f = buildFilmography([movie(1)], [{ id: 2, media_type: "tv", name: "X", first_air_date: "2020-01-01", job: "Creator" }, { id: 2, media_type: "tv", name: "X", first_air_date: "2020-01-01", job: "Executive Producer", episode_count: 8 }]);
    const e = f.find((x) => x.id === 2)!;
    expect(e.jobs).toEqual(["Creator", "Producer"]);
    expect(e.roles).toEqual(["Writing", "Producing"]);
    expect(f.find((x) => x.id === 1)!.episodes).toBeNull();
  });
  it("shows role + episode count on the line", () => {
    const f = buildFilmography([tv(1, { character: "Mark Scout", episode_count: 19 }), tv(2, { character: "Cameo", episode_count: 1 })], []);
    expect(roleText(f.find((e) => e.id === 1)!)).toBe("Mark Scout · 19 episodes");
    expect(roleText(f.find((e) => e.id === 2)!)).toBe("Cameo · 1 episode");
    expect(episodesText(2)).toBe("2 episodes");
  });
  it("hides talk / news / reality guest spots and 'Self' roles as appearances; sketch casts and hosts of long runs are real credits", () => {
    const f = buildFilmography(
      [
        tv(1, { character: "Self - Guest", genre_ids: [10767, 35], episode_count: 3 }),
        tv(2, { character: "Self", genre_ids: [18], episode_count: 4 }),
        tv(3, { character: "Various", genre_ids: [10767, 35], episode_count: 4 }),
        tv(4, { character: "Various", genre_ids: [10767, 35], episode_count: 150 }),
        tv(5, { character: "Self - Host", genre_ids: [10767], episode_count: 400 }),
        tv(6, { character: "", genre_ids: [10764], episode_count: 12 }),
        tv(7, { character: "Self - Narrator", genre_ids: [99], episode_count: 6 }),
        tv(8, { character: "Mark", genre_ids: [18], episode_count: 1 }),
      ],
      [],
    );
    const app = Object.fromEntries(f.map((e) => [e.id, e.appearance]));
    expect(app).toEqual({ 1: true, 2: true, 3: true, 4: false, 5: false, 6: true, 7: false, 8: false });
    expect(f.find((e) => e.id === 5)!.host).toBe(true);
    expect(f.find((e) => e.id === 4)!.host).toBe(false);
  });
});

describe("meaningful TV and ranking", () => {
  const f = buildFilmography(
    [tv(1, { episode_count: 19 }), tv(2, { episode_count: 2 }), tv(3, { episode_count: 3 }), tv(4, { character: "Self - Host", genre_ids: [10767], episode_count: 300 })],
    [{ id: 5, media_type: "tv", name: "Made", first_air_date: "2020-01-01", job: "Creator", vote_count: 100 }],
  );
  const by = (id: number) => f.find((e) => e.id === id)!;
  it("needs a few episodes (or a creator credit) and no appearance", () => {
    expect([1, 2, 3, 4, 5].map((id) => isMeaningfulTv(by(id)))).toEqual([true, false, true, true, true]);
  });
  it("weights by share of the show; a host counts for little", () => {
    expect(tvProminence({ episodes: 40, host: false })).toBe(1);
    expect(tvProminence({ episodes: 12, host: false })).toBe(0.9);
    expect(tvProminence({ episodes: 5, host: false })).toBe(0.7);
    expect(tvProminence({ episodes: 3, host: false })).toBe(0.5);
    expect(tvProminence({ episodes: 300, host: true })).toBeCloseTo(0.3);
    expect(tvProminence({ episodes: null, host: false })).toBe(1);
    expect(rankWeight({ media: "movie", voteCount: 1000, episodes: null, host: false })).toBe(1000);
    expect(rankWeight({ media: "tv", voteCount: 1000, episodes: 20, host: false })).toBe(2500);
  });
});

describe("Known for with shows", () => {
  it("a TV-first actor leads with their shows; guest spots, talk shows and unaired shows stay out", () => {
    const f = buildFilmography(
      [
        tv(1, { name: "Shameless", vote_count: 3600, episode_count: 134 }),
        tv(2, { name: "The Bear", vote_count: 2000, episode_count: 46 }),
        tv(3, { name: "Guest", vote_count: 9000, episode_count: 2 }),
        tv(4, { name: "Late Night", vote_count: 9000, episode_count: 40, character: "Self - Guest", genre_ids: [10767] }),
        tv(5, { name: "Future", first_air_date: "2027-01-01", vote_count: 5000 }),
        movie(10, { title: "Movie 43", vote_count: 2600, order: 4 }),
        movie(11, { title: "Cameo", vote_count: 2000, order: 30 }),
      ],
      [],
    );
    const k = pickKnownFor(f, "Acting", today, 3);
    expect(k.map((e) => e.title)).toEqual(["Shameless", "The Bear", "Movie 43"]);
  });
  it("a movie-first actor keeps their movies on top", () => {
    const f = buildFilmography(
      [
        ...[1, 2, 3, 4, 5, 6, 7].map((i) => movie(i, { vote_count: 20000 - i * 1000, order: i })),
        tv(20, { name: "A Show", vote_count: 1500, episode_count: 8 }),
      ],
      [],
    );
    const k = pickKnownFor(f, "Acting", today, 8);
    expect(k.slice(0, 7).every((e) => e.media === "movie")).toBe(true);
    expect(k[7].title).toBe("A Show");
  });
  it("mixes a show in by its weighted votes", () => {
    const f = buildFilmography([movie(1, { vote_count: 8000, order: 0 }), movie(2, { vote_count: 2000, order: 1 }), tv(3, { vote_count: 3000, episode_count: 19 })], []);
    expect(pickKnownFor(f, "Acting", today).map((e) => e.title)).toEqual(["M1", "S3", "M2"]);
  });
  it("small casts of movies still use every movie when the billed ones are too few", () => {
    const f = buildFilmography([movie(1, { order: 40 }), movie(2, { order: 41 })], []);
    expect(pickKnownFor(f, "Acting", today).map((e) => e.id)).toEqual([1, 2]);
  });
  it("a movie director with only TV producer credits besides keeps Directing as the field", () => {
    const f = buildFilmography([], [
      { id: 1, media_type: "movie", title: "Film", release_date: "2010-01-01", poster_path: "/p", vote_count: 100, job: "Director" },
      ...[2, 3, 4].map((id): RawMovieCredit => ({ id, media_type: "tv", name: `T${id}`, first_air_date: "2012-01-01", poster_path: "/p", vote_count: 4000, job: "Executive Producer", episode_count: 30 })),
    ]);
    expect(pickKnownFor(f, "Directing", today).map((e) => e.title)).toEqual(["Film"]);
  });
  it("directors: a show they created counts, a single directed episode doesn't", () => {
    const f = buildFilmography([], [
      { id: 1, media_type: "movie", title: "Film", release_date: "2010-01-01", poster_path: "/p", vote_count: 100, job: "Director" },
      { id: 2, media_type: "tv", name: "Series", first_air_date: "2012-01-01", poster_path: "/p", vote_count: 4000, job: "Director", episode_count: 1 },
      { id: 3, media_type: "tv", name: "Own Show", first_air_date: "2013-01-01", poster_path: "/p", vote_count: 300, job: "Director", episode_count: 9 },
    ]);
    expect(pickKnownFor(f, "Directing", today).map((e) => e.title)).toEqual(["Own Show", "Film"]);
  });
});

describe("filmography rows with shows", () => {
  const f = buildFilmography(
    [movie(1, { vote_count: 1000 }), tv(1, { vote_count: 400, first_air_date: "2022-02-17", episode_count: 19, character: "Mark" }), tv(2, { character: "Self - Guest", genre_ids: [10767], episode_count: 5, first_air_date: "2010-01-01" })],
    [{ id: 3, media_type: "tv", name: "Produced", first_air_date: "2018-01-01", job: "Executive Producer", episode_count: 10 }],
  );
  const rows = toRows(f, new Map([[1, { rt: 90 }]]), 400, new Map([[1, { years: "2022–present", scores: { rt: 95 } }]]));
  it("carries tv flags, runs, scores per media and a comparable sort weight", () => {
    const show = rows.find((r) => r.tv && r.id === 1)!;
    const film = rows.find((r) => !r.tv && r.id === 1)!;
    expect(show).toMatchObject({ tv: 1, years: "2022–present", rt: 95, votes: 1000, line: "Mark · 19 episodes" });
    expect(film.rt).toBe(90);
    expect(film.tv).toBeUndefined();
    expect(rows.find((r) => r.tv && r.id === 2)!.app).toBe(1);
  });
  it("filters by media and counts the role chips per media", () => {
    const o = { role: "Acting" as const, sort: "newest" as const, appearances: false, today };
    expect(selectRows(rows, { ...o, media: "tv" }).released.map((r) => r.id)).toEqual([1]);
    expect(selectRows(rows, { ...o, media: "movie" }).released.map((r) => [r.tv ?? 0, r.id])).toEqual([[0, 1]]);
    expect(selectRows(rows, o).released).toHaveLength(2);
    expect(selectRows(rows, { ...o, media: "tv", appearances: true }).released.map((r) => r.id).sort()).toEqual([1, 2]);
    expect(rowRoleCounts(rows, "movie")).toEqual([{ role: "Acting", count: 1 }]);
    expect(rowRoleCounts(rows, "tv")).toEqual([{ role: "Acting", count: 1 }, { role: "Producing", count: 1 }]);
    expect(rowRoleCounts(rows)).toEqual([{ role: "Acting", count: 2 }, { role: "Producing", count: 1 }]);
  });
  it("drops appearances then the least-voted rows when trimming, weighting shows onto the movie scale", () => {
    const kept = toRows(f, new Map(), 2);
    expect(kept).toHaveLength(2);
    expect(kept.every((r) => !r.app)).toBe(true);
  });
  it("parses ?type=", () => {
    expect(parsePersonMedia("tv")).toBe("tv");
    expect(parsePersonMedia("movies")).toBe("movie");
    expect(parsePersonMedia(["tv", "movies"])).toBe("tv");
    expect(parsePersonMedia("nope")).toBe("all");
    expect(parsePersonMedia(undefined)).toBe("all");
  });
});

describe("Watch tonight with shows", () => {
  const f = buildFilmography([tv(1, { vote_count: 3000, episode_count: 19 }), tv(2, { vote_count: 500, episode_count: 40 }), tv(3, { episode_count: 1 }), tv(4, { character: "Self", episode_count: 30 }), movie(9)], []);
  it("only considers meaningful credits and keeps those that stream, best first", () => {
    expect(tonightShowIds(f).sort()).toEqual([1, 2]);
    expect(pickTonightShows(f, new Set([1, 2, 3, 4, 9])).map((e) => e.id)).toEqual([1, 2]);
    expect(pickTonightShows(f, new Set([2])).map((e) => e.id)).toEqual([2]);
    expect(pickTonightShows(f, new Set([1, 2]), 1).map((e) => e.id)).toEqual([1]);
    expect(pickTonightShows(f, new Set())).toEqual([]);
  });
  it("merges by weight when there are shows; leaves the movies' order otherwise", () => {
    type Card = { kind: "movie" | "show"; weight: number; id: string };
    const m: Card[] = [{ kind: "movie", weight: 10, id: "m1" }, { kind: "movie", weight: 500, id: "m2" }];
    const s: Card[] = [{ kind: "show", weight: 100, id: "s1" }, { kind: "show", weight: 500, id: "s2" }];
    expect(mergeTonight(m, [], 24).map((x) => x.id)).toEqual(["m1", "m2"]);
    expect(mergeTonight(m, s, 24).map((x) => x.id)).toEqual(["m2", "s2", "s1", "m1"]);
    expect(mergeTonight(m, s, 2).map((x) => x.id)).toEqual(["m2", "s2"]);
  });
});
