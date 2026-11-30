import { describe, expect, it } from "vitest";
import type { MovieItem } from "./movies-query";
import { addTitleHits, dropdownGroups, mergeMovies, mergeTv, normalizeQuery, parseSearchRequest, splitMulti, toCardItem, tvOutranks, type KnownMovie } from "./search";

const today = "2026-11-23";
const sp = (s: string) => new URLSearchParams(s);

describe("query validation", () => {
  it("accepts 2–80 characters and normalizes them", () => {
    expect(normalizeQuery("  Odyssey ")).toBe("Odyssey");
    expect(normalizeQuery("Zen\u200Bdaya\u202E")).toBe("Zendaya");
    expect(normalizeQuery("a   b\tc")).toBe("a b c");
    expect(normalizeQuery("e\u0301x")).toBe("éx");
    expect(normalizeQuery("x".repeat(80))).toHaveLength(80);
  });
  it("rejects too short, too long, empty and non-strings", () => {
    expect(normalizeQuery("a")).toBeNull();
    expect(normalizeQuery("  a ")).toBeNull();
    expect(normalizeQuery("x".repeat(81))).toBeNull();
    expect(normalizeQuery("x".repeat(100_000))).toBeNull();
    expect(normalizeQuery("")).toBeNull();
    expect(normalizeQuery(null)).toBeNull();
    expect(normalizeQuery(["ab"])).toBeNull();
  });
  it("parses type and page, rejecting anything out of range", () => {
    expect(parseSearchRequest(sp("q=nolan"))).toEqual({ q: "nolan", type: "multi", page: 1 });
    expect(parseSearchRequest(sp("q=nolan&type=movie&page=3"))).toEqual({ q: "nolan", type: "movie", page: 3 });
    expect(parseSearchRequest(sp("q=nolan&type=tv&page=2"))).toEqual({ q: "nolan", type: "tv", page: 2 });
    expect(parseSearchRequest(sp("q=nolan&type=anime"))).toBeNull();
    expect(parseSearchRequest(sp("q=nolan&page=0"))).toBeNull();
    expect(parseSearchRequest(sp("q=nolan&page=999"))).toBeNull();
    expect(parseSearchRequest(sp("q=nolan&page=abc"))).toBeNull();
    expect(parseSearchRequest(sp("type=movie"))).toBeNull();
  });
});

describe("splitMulti", () => {
  it("keeps movies and people, drops TV hits and adult, in TMDB's order; a person's known-for line includes their TV shows", () => {
    const { movies, people, peopleFirst } = splitMulti([
      { id: 1, media_type: "movie", title: "Oppenheimer", release_date: "2023-07-19", poster_path: "/a.jpg" },
      { id: 2, media_type: "tv", name: "Some Show" },
      { id: 3, media_type: "person", name: "Christopher Nolan", known_for_department: "Directing", profile_path: "/p.jpg", known_for: [{ title: "Inception", media_type: "movie" }, { name: "A Series", media_type: "tv" }] },
      { id: 4, media_type: "movie", title: "Adult", adult: true },
      { id: 5, media_type: "movie", title: "The Odyssey", release_date: "" },
    ]);
    expect(peopleFirst).toBe(false);
    expect(movies.map((m) => m.id)).toEqual([1, 5]);
    expect(movies[1].releaseDate).toBeNull();
    expect(people).toEqual([{ id: 3, name: "Christopher Nolan", profilePath: "/p.jpg", department: "Directing", knownFor: ["Inception", "A Series"] }]);
  });
  it("a TV-first actor's known-for line lists shows and movies in TMDB's order, three at most, skipping untitled entries", () => {
    const { people } = splitMulti([
      {
        id: 55638,
        media_type: "person",
        name: "Adam Scott",
        known_for_department: "Acting",
        known_for: [{ name: "Severance", media_type: "tv" }, { media_type: "tv" }, { title: "Step Brothers", media_type: "movie" }, { name: "Parks and Recreation", media_type: "tv" }, { name: "Party Down", media_type: "tv" }],
      },
    ]);
    expect(people[0].knownFor).toEqual(["Severance", "Step Brothers", "Parks and Recreation"]);
  });
});

describe("splitMulti order", () => {
  it("flags people first when TMDB ranks a person on top", () => {
    const r = splitMulti([
      { id: 3, media_type: "person", name: "Nolan" },
      { id: 1, media_type: "movie", title: "Film" },
    ]);
    expect(r.peopleFirst).toBe(true);
    // …or when a person's name contains the query and no movie title starts with it.
    const mixed = [
      { id: 1, media_type: "movie", title: "Facing Nolan" },
      { id: 3, media_type: "person", name: "Christopher Nolan" },
    ];
    expect(splitMulti(mixed, "nolan").peopleFirst).toBe(true);
    expect(splitMulti(mixed, "facing").peopleFirst).toBe(false);
    expect(splitMulti(mixed).peopleFirst).toBe(false);
    expect(splitMulti([{ id: 1, media_type: "tv", name: "x" }, { id: 1, media_type: "movie", title: "Film" }, { id: 3, media_type: "person", name: "N" }]).peopleFirst).toBe(false);
  });
});

const none = { value: null, count: null, faded: false };
const item = (over: Partial<MovieItem> = {}): MovieItem => ({
  tmdbId: 10, title: "Known", posterPath: "/k.jpg", backdropPath: null, posterColor: null, trailerKey: null, overview: null, runtime: 100,
  usTheatricalDate: "2026-09-01", homeReleaseDate: "2026-11-20", homeFallback: false, homeLabel: "3 days ago", theatersLabel: "", atHome: false, genres: [], tomatometer: none, popcornmeter: none, imdb: none, where: [], ...over,
});
const known = (over: Partial<KnownMovie> = {}, itemOver: Partial<MovieItem> = {}): KnownMovie => ({
  item: item(itemOver), usDigitalDate: null, usPhysicalDate: null, mdblistDigitalDate: null, inTheaters: false, isListed: true, ...over,
});
const netflix = { key: "netflix", name: "Netflix", logoPath: "/n.jpg", url: "https://n", direct: true };

describe("mergeMovies", () => {
  it("adds services for streaming movies we know", () => {
    const k = known({}, { where: [{ type: "stream", services: [netflix] }] });
    const [m] = mergeMovies([{ id: 10, title: "Known", releaseDate: "2026-09-01", posterPath: "/t.jpg" }], new Map([[10, k]]), today);
    expect(m.status).toEqual({ kind: "streaming", rentBuyOnly: false });
    expect(m.services.map((s) => s.key)).toEqual(["netflix"]);
    expect(m.label).toBe("");
    expect(m.year).toBe("2026");
    expect(m.posterPath).toBe("/t.jpg");
  });
  it("says 'In theaters' for a known movie in theaters and 'Coming …' for unknown future ones", () => {
    const theaters = known({ inTheaters: true }, { where: [] });
    const out = mergeMovies(
      [
        { id: 10, title: "Known", releaseDate: "2026-11-01", posterPath: null },
        { id: 11, title: "Future", releaseDate: "2027-03-06", posterPath: null },
        { id: 12, title: "Old", releaseDate: "1994-10-14", posterPath: null },
      ],
      new Map([[10, theaters]]),
      today,
    );
    expect(out.map((m) => m.label)).toEqual(["In theaters", "Coming Mar 6, 2027", ""]);
    expect(out[1].services).toEqual([]);
    expect(out[2].status).toEqual({ kind: "none" });
    expect(out[2].year).toBe("1994");
  });
  it("keeps order, drops duplicates, falls back to our poster", () => {
    const k = known({}, { posterPath: "/ours.jpg" });
    const out = mergeMovies(
      [
        { id: 10, title: "A", releaseDate: null, posterPath: null },
        { id: 20, title: "B", releaseDate: null, posterPath: null },
        { id: 10, title: "A again", releaseDate: null, posterPath: null },
      ],
      new Map([[10, k]]),
      today,
    );
    expect(out.map((m) => m.id)).toEqual([10, 20]);
    expect(out[0].posterPath).toBe("/ours.jpg");
  });
});

describe("toCardItem", () => {
  it("uses our data (scores, services) when known and a TMDB-only card otherwise", () => {
    const k = known({}, { where: [{ type: "stream", services: [netflix] }], tomatometer: { value: 91, count: 200, faded: false } });
    const a = toCardItem({ id: 10, title: "Known", releaseDate: "2026-09-01", posterPath: "/k.jpg" }, k, today);
    expect(a.item.tomatometer.value).toBe(91);
    expect(a.item.homeLabel).toBe("3 days ago");
    const b = toCardItem({ id: 99, title: "Stranger", releaseDate: "2027-01-02", posterPath: null }, undefined, today);
    expect(b.item.where).toEqual([]);
    expect(b.item.homeLabel).toBe("Coming Jan 2, 2027");
    const c = toCardItem({ id: 98, title: "Oldie", releaseDate: "1994-10-14", posterPath: null }, undefined, today);
    expect(c.item.homeLabel).toBe("1994");
    expect(c.note).toBe(""); // the chip already says the year
  });
});

const MULTI = [
  { id: 95396, media_type: "tv", name: "Severance", first_air_date: "2022-02-18", poster_path: "/s.jpg" },
  { id: 5072, media_type: "movie", title: "Severance", release_date: "2006-09-01", poster_path: "/m.jpg" },
  { id: 7, media_type: "tv", name: "Severance: Making Of", first_air_date: "", poster_path: null },
  { id: 8, media_type: "tv", name: "Adult Show", adult: true },
  { id: 3, media_type: "person", name: "Joan Severance", known_for_department: "Acting", known_for: [{ title: "Lethal Weapon 3", media_type: "movie" }] },
];

describe("TV results", () => {
  it("are kept in TMDB's order, with year and poster", () => {
    const r = splitMulti(MULTI, "severance");
    expect(r.tv).toEqual([
      { id: 95396, name: "Severance", firstAirDate: "2022-02-18", posterPath: "/s.jpg" },
      { id: 7, name: "Severance: Making Of", firstAirDate: null, posterPath: null },
    ]);
    expect(r.movies.map((m) => m.id)).toEqual([5072]);
    expect(r.people.map((p) => p.id)).toEqual([3]);
    // TMDB ranks the show first, so the dropdown lists it above the movie.
    expect(r.tvFirst).toBe(true);
    expect(r.peopleFirst).toBe(false);
  });
  it("a show named like the query outranks movies that only contain it", () => {
    expect(tvOutranks("severance", [{ title: "The Severance Package" }], [{ name: "Severance" }])).toBe(true);
    expect(tvOutranks("severance", [{ title: "Severance" }], [{ name: "Severance" }])).toBe(false);
    expect(tvOutranks("", [], [{ name: "x" }])).toBe(false);
  });
  it("become result rows: first-air year, no duplicates", () => {
    const hits = splitMulti([...MULTI, ...MULTI], "").tv;
    expect(mergeTv(hits)).toEqual([
      { id: 95396, name: "Severance", year: "2022", posterPath: "/s.jpg" },
      { id: 7, name: "Severance: Making Of", year: null, posterPath: null },
    ]);
  });
  it("the dropdown caps each group", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: 100 + i, media_type: "tv", name: `Show ${i}`, first_air_date: "2020-01-01" }));
    const hits = splitMulti([...many, ...MULTI], "show");
    const g = dropdownGroups(hits);
    expect(g.tv).toHaveLength(3);
    expect(g.movies).toHaveLength(1);
    expect(g.tvFirst).toBe(true);
  });
  it("a person whose name contains the query still comes first when no title starts with it", () => {
    const r = splitMulti([{ id: 1, media_type: "tv", name: "Facing Nolan" }, { id: 3, media_type: "person", name: "Christopher Nolan" }], "nolan");
    expect(r.peopleFirst).toBe(true);
    expect(splitMulti([{ id: 1, media_type: "tv", name: "Nolan Show" }, { id: 3, media_type: "person", name: "Christopher Nolan" }], "nolan").peopleFirst).toBe(false);
  });
});

describe("addTitleHits (list: Add titles)", () => {
  const movies = [{ id: 5, title: "Movie", year: "2020", posterPath: null, label: "Streaming" }] as never;
  const tv = [{ id: 5, name: "Show", year: "2022", posterPath: "/s.jpg" }];
  it("lists movies and shows with distinct keys (a show's is negative), the group TMDB ranks first leading", () => {
    expect(addTitleHits({ movies, tv }).map((h) => [h.key, h.media, h.title])).toEqual([[5, "movie", "Movie"], [-5, "tv", "Show"]]);
    expect(addTitleHits({ movies, tv, tvFirst: true }).map((h) => h.media)).toEqual(["tv", "movie"]);
    expect(addTitleHits({ movies, tv })[1]).toMatchObject({ id: 5, label: "TV show", year: "2022" });
    expect(addTitleHits(null)).toEqual([]);
    expect(addTitleHits({ movies })).toHaveLength(1);
  });
});
