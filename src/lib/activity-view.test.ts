import { describe, expect, it } from "vitest";
import {
  ACTIVITY_SORTS,
  RATED_PATCH,
  activityCounts,
  activityGenres,
  activityHref,
  activityNote,
  activityQuery,
  applyActivityView,
  filtersActive,
  parseActivityParams,
  sortsFor,
  type ActivityBase,
  type ActivityCtx,
  type ActivityParams,
  type ActivityTitle,
} from "./activity-view";
import type { MovieItem } from "./movies-query";

const score = (value: number | null, faded = false) => ({ value, count: 100, faded });
let n = 0;
/** A title with just what the view reads. Dates are days in Jan 2026. */
function title(over: Partial<Omit<ActivityTitle, "movie">> & { movie?: Partial<MovieItem> } = {}): ActivityTitle {
  const id = over.tmdbId ?? ++n;
  const { movie, ...rest } = over;
  const mediaType = rest.mediaType ?? "movie";
  return {
    key: mediaType === "tv" ? -id : id,
    mediaType,
    tmdbId: id,
    status: "watched",
    addedAt: new Date(2026, 0, 1),
    statusChangedAt: new Date(2026, 0, 10),
    watchedAt: null,
    rating: null,
    ratedAt: null,
    hasReview: false,
    firstReleaseDate: "2020-05-05",
    sortTitle: `title ${id}`,
    streamDate: null,
    nowStreaming: false,
    ...rest,
    movie: { tmdbId: id, title: `Title ${id}`, genres: [], runtime: 100, where: [], tomatometer: score(null), popcornmeter: score(null), imdb: score(null), ...movie } as MovieItem,
  };
}
const params = (q: Record<string, string> = {}, shelf: "watched" | "want_to_watch" = "watched"): ActivityParams => parseActivityParams(q, shelf);
const ctx: ActivityCtx = { myServices: ["netflix"], seen: new Set(), thisYear: 2026 };
const ids = (xs: ActivityTitle[]) => xs.map((x) => x.tmdbId);
const on = (key: string) => ({ key, name: key, logoPath: null, url: null }) as never;

describe("parseActivityParams", () => {
  it("defaults: all media, the page's default shelf, recent, 60 per page", () => {
    expect(params({}, "want_to_watch")).toMatchObject({ media: "all", shelf: "want_to_watch", sort: "recent", rating: "any", n: 60, mine: false, seen: "any" });
    expect(params({}, "watched").shelf).toBe("watched");
  });
  it("reads every param and ignores junk", () => {
    const p = params({ type: "tv", shelf: "stopped", sort: "rating", q: "  dune  ", rating: "4", review: "1", genres: "Drama, Comedy,Drama", released: "2000-2010", len: "105", mine: "1", seen: "unseen", n: "120" });
    expect(p).toMatchObject({ media: "tv", shelf: "stopped", sort: "rating", q: "dune", rating: "4", review: true, genres: ["Drama", "Comedy"], released: "2000-2010", len: 105, mine: true, seen: "unseen", n: 120 });
    expect(params({ type: "x", shelf: "x", sort: "x", rating: "9", seen: "x", len: "5", released: "junk", n: "-3" })).toMatchObject({ media: "all", shelf: "watched", sort: "recent", rating: "any", seen: "any", len: null, released: "all", n: 60 });
    expect(params({ n: "999999" }).n).toBe(2000);
  });
  it("the every-shelf scope behind the Ratings shortcut", () => {
    expect(params({ shelf: "all", rating: "rated", sort: "rated" })).toMatchObject({ shelf: "all", rating: "rated", sort: "rated" });
  });
  it("Stopped is for shows; a sort the shelf doesn't have falls back to recent", () => {
    expect(params({ type: "movies", shelf: "stopped" }).shelf).toBe("watched");
    expect(params({ shelf: "want", sort: "rating" }, "watched").sort).toBe("recent");
    expect(params({ shelf: "watched", sort: "streaming" }).sort).toBe("recent");
    expect(params({ shelf: "watched", sort: "watched" }).sort).toBe("watched");
  });
  it("arrays take the first value; the old ?all=1 means everything", () => {
    expect(params({ shelf: ["want", "x"] as never }).shelf).toBe("want_to_watch");
    expect(params({ all: "1" }).n).toBe(2000);
  });
});

describe("hidden sorts", () => {
  it("only sorts that apply to the shelf are offered", () => {
    const keys = (s: Parameters<typeof sortsFor>[0]) => sortsFor(s).map((x) => x.key);
    expect(keys("want_to_watch")).not.toContain("rating");
    expect(keys("want_to_watch")).not.toContain("watched");
    expect(keys("want_to_watch")).toContain("streaming");
    expect(keys("watched")).toEqual(expect.arrayContaining(["watched", "rated", "rating", "release", "rt", "pop", "imdb", "title", "added", "recent"]));
    expect(keys("watched")).not.toContain("streaming");
    expect(keys("all")).toHaveLength(ACTIVITY_SORTS.length);
  });
});

describe("URLs", () => {
  const base: ActivityBase = { path: "/u/sam", defaultShelf: "watched" };
  it("leave defaults out", () => {
    expect(activityHref(base, params())).toBe("/u/sam");
    expect(activityHref(base, params(), { shelf: "want_to_watch" })).toBe("/u/sam?shelf=want");
    expect(activityHref(base, params(), { media: "tv", sort: "imdb", mine: true })).toBe("/u/sam?type=tv&sort=imdb&mine=1");
  });
  it("a change starts again at the first page; a shelf / sort that no longer fits goes back to the default", () => {
    expect(activityHref(base, params({ n: "180" }), { mine: true })).toBe("/u/sam?mine=1");
    expect(activityHref(base, params({ n: "60" }), { n: 120 })).toBe("/u/sam?n=120");
    expect(activityHref(base, params({ type: "tv", shelf: "stopped" }), { media: "movie" })).toBe("/u/sam?type=movies");
    expect(activityHref(base, params({ sort: "rating" }), { shelf: "want_to_watch" })).toBe("/u/sam?shelf=want");
  });
  it("hash and fixed params", () => {
    expect(activityHref({ path: "/library", hash: "shelves", defaultShelf: "want_to_watch", fixed: { a: "1" } }, params({}, "want_to_watch"), { sort: "added" })).toBe("/library?a=1&sort=added#shelves");
  });
  it("round-trips every filter", () => {
    const p = params({ type: "tv", shelf: "watching", sort: "added", q: "the bear", rating: "unrated", review: "1", genres: "Drama,Comedy", released: "last-5", len: "90", mine: "1", seen: "seen", n: "120" });
    const back = parseActivityParams(Object.fromEntries(new URLSearchParams(activityQuery(p, "watched"))), "watched");
    expect(back).toEqual(p);
  });
  it("the Ratings shortcut", () => {
    expect(activityHref(base, params(), RATED_PATCH)).toBe("/u/sam?shelf=all&sort=rated&rating=rated");
  });
  it("filtersActive ignores shelf, media, sort and paging", () => {
    expect(filtersActive(params({ type: "tv", shelf: "want", sort: "title", n: "120" }))).toBe(false);
    for (const q of [{ q: "x" } as Record<string, string>, { rating: "rated" }, { review: "1" }, { genres: "Drama" }, { released: "this-year" }, { len: "90" }, { mine: "1" }, { seen: "seen" }]) expect(filtersActive(params(q))).toBe(true);
  });
});

describe("applyActivityView: filters", () => {
  const a = title({ tmdbId: 1, rating: 20, hasReview: true, movie: { genres: ["Drama"], title: "Amélie", runtime: 122, where: [{ services: [on("netflix")] }] as never } });
  const b = title({ tmdbId: 2, rating: 14, firstReleaseDate: "2026-02-02", movie: { genres: ["Comedy"], title: "Big Fish", runtime: 90, where: [{ services: [on("hulu")] }] as never } });
  const c = title({ tmdbId: 3, rating: null, firstReleaseDate: "2005-01-01", movie: { genres: ["Drama", "Comedy"], runtime: null } });
  const d = title({ tmdbId: 4, status: "want_to_watch", mediaType: "tv", movie: { genres: ["Drama"], title: "Show" } });
  const all = [a, b, c, d];
  const run = (q: Record<string, string>, extra: Partial<ActivityCtx> = {}) => ids(applyActivityView(all, params({ shelf: "all", sort: "title", ...q }), { ...ctx, ...extra }));

  it("shelf and media", () => {
    expect(ids(applyActivityView(all, params({ shelf: "watched", sort: "title" }), ctx))).toEqual([1, 2, 3]);
    expect(ids(applyActivityView(all, params({ shelf: "want", sort: "title" }), ctx))).toEqual([4]);
    expect(run({ type: "tv" })).toEqual([4]);
    expect(run({ type: "movies" })).toEqual([1, 2, 3]);
  });
  it("search folds accents and needs every word", () => {
    expect(run({ q: "amelie" })).toEqual([1]);
    expect(run({ q: "big fish" })).toEqual([2]);
    expect(run({ q: "big nope" })).toEqual([]);
  });
  it("rating", () => {
    expect(run({ rating: "rated" })).toEqual([1, 2]);
    expect(run({ rating: "unrated" })).toEqual([3, 4]);
    expect(run({ rating: "4" })).toEqual([1]); // 5★ yes, 3.5★ no
    expect(run({ rating: "3" })).toEqual([1, 2]);
  });
  it("has a written review", () => expect(run({ review: "1" })).toEqual([1]));
  it("genres match any picked", () => {
    expect(run({ genres: "Comedy" })).toEqual([2, 3]);
    expect(run({ genres: "Drama,Comedy" })).toEqual([1, 2, 3, 4]);
  });
  it("released uses the first release year; unknown dates drop out", () => {
    expect(run({ released: "this-year" })).toEqual([2]);
    expect(run({ released: "2000-2010" })).toEqual([3]);
    expect(run({ released: "2020-" })).toEqual([1, 2, 4]);
  });
  it("length: a title with an unknown runtime is left out once a length is set", () => {
    expect(run({ len: "105" })).toEqual([2, 4]);
    expect(run({ len: "90" })).toEqual([2]);
  });
  it("on my services uses the viewer's services", () => {
    expect(run({ mine: "1" })).toEqual([1]);
    expect(run({ mine: "1" }, { myServices: [] })).toEqual([]);
    expect(run({ mine: "1" }, { myServices: ["hulu"] })).toEqual([2]);
  });
  it("seen by me (a friend's shelves): the viewer's watched keys", () => {
    const seen = new Set([1, -4]);
    expect(run({ seen: "seen" }, { seen })).toEqual([1, 4]);
    expect(run({ seen: "unseen" }, { seen })).toEqual([2, 3]);
  });
  it("filters combine", () => expect(run({ rating: "rated", genres: "Drama", mine: "1" })).toEqual([1]));
});

describe("applyActivityView: sorts", () => {
  const d = (day: number) => new Date(2026, 0, day);
  const rows = [
    title({ tmdbId: 1, statusChangedAt: d(3), watchedAt: d(1), ratedAt: d(9), rating: 12, addedAt: d(5), firstReleaseDate: "2001-01-01", streamDate: "2026-03-01", sortTitle: "c", movie: { tomatometer: score(40), popcornmeter: score(90, true), imdb: score(7.1) } }),
    title({ tmdbId: 2, statusChangedAt: d(2), watchedAt: d(8), ratedAt: d(2), rating: 20, addedAt: d(1), firstReleaseDate: "2022-01-01", streamDate: "2025-01-01", sortTitle: "a", movie: { tomatometer: score(90), popcornmeter: score(50), imdb: score(8.8) } }),
    title({ tmdbId: 3, statusChangedAt: d(4), watchedAt: null, ratedAt: null, rating: null, addedAt: d(9), firstReleaseDate: null, streamDate: null, sortTitle: "b", movie: { tomatometer: score(null), popcornmeter: score(null), imdb: score(null) } }),
    title({ tmdbId: 4, statusChangedAt: d(1), watchedAt: d(7), ratedAt: d(7), rating: 20, addedAt: d(2), firstReleaseDate: "2010-01-01", streamDate: "2026-03-01", sortTitle: "d", movie: { tomatometer: score(90), popcornmeter: score(null), imdb: score(8.8) } }),
  ];
  const sorted = (sort: string) => ids(applyActivityView(rows, params({ shelf: "all", sort }), ctx));
  it("recently updated: last moved first", () => expect(sorted("recent")).toEqual([3, 1, 2, 4]));
  it("date watched: a watched title without a date falls back to when it moved", () => {
    // 2: Jan 8, 4: Jan 7, 3 (no date): moved Jan 4, 1: Jan 1
    expect(sorted("watched")).toEqual([2, 4, 3, 1]);
  });
  it("date rated: unrated last", () => expect(sorted("rated")).toEqual([1, 4, 2, 3]));
  it("rating high to low: ties by date rated, unrated last", () => expect(sorted("rating")).toEqual([4, 2, 1, 3]));
  it("date added, newest first", () => expect(sorted("added")).toEqual([3, 1, 4, 2]));
  it("release date, newest first, unknown last", () => expect(sorted("release")).toEqual([2, 4, 1, 3]));
  it("streaming date, latest first, unknown last; ties by last moved", () => expect(sorted("streaming")).toEqual([1, 4, 2, 3]));
  it("score sorts ignore faded and missing scores", () => {
    expect(sorted("rt")).toEqual([2, 4, 1, 3]); // 90, 90 (2 moved later than 4), 40, none
    expect(sorted("pop")).toEqual([2, 3, 1, 4]); // 50; the faded 90 and the missing ones come last, by recency
    expect(sorted("imdb")).toEqual([2, 4, 1, 3]);
  });
  it("title A to Z", () => expect(sorted("title")).toEqual([2, 3, 1, 4]));
  it("input order never matters", () => {
    expect(ids(applyActivityView([...rows].reverse(), params({ shelf: "all", sort: "rating" }), ctx))).toEqual([4, 2, 1, 3]);
  });
});

describe("counts, genres and the note", () => {
  const rows = [
    title({ tmdbId: 1, rating: 8, movie: { genres: ["Drama"] } }),
    title({ tmdbId: 2, status: "want_to_watch", movie: { genres: ["Drama", "Comedy"] } }),
    title({ tmdbId: 3, mediaType: "tv", status: "stopped", rating: 12, movie: { genres: ["Comedy"] } }),
  ];
  it("shelf counts follow Media; rated counts titles on any shelf", () => {
    expect(activityCounts(rows, "all")).toEqual({ shelves: { want_to_watch: 1, watching: 0, watched: 1, stopped: 1 }, all: 3, rated: 2 });
    expect(activityCounts(rows, "movie")).toMatchObject({ all: 2, rated: 1, shelves: { stopped: 0 } });
    expect(activityCounts(rows, "tv")).toMatchObject({ all: 1, rated: 1, shelves: { stopped: 1 } });
  });
  it("genres of the shelf, most first", () => {
    expect(activityGenres(rows, { media: "all", shelf: "all" })).toEqual([{ name: "Comedy", count: 2 }, { name: "Drama", count: 2 }]);
    expect(activityGenres(rows, { media: "all", shelf: "want_to_watch" })).toEqual([{ name: "Comedy", count: 1 }, { name: "Drama", count: 1 }]);
    expect(activityGenres(rows, { media: "tv", shelf: "all" })).toEqual([{ name: "Comedy", count: 1 }]);
  });
  it("one note rule: stars when visible, then a date that follows the sort", () => {
    const e = title({ status: "watched", rating: 18, watchedAt: new Date(2026, 10, 26, 12), ratedAt: new Date(2026, 10, 27, 12), addedAt: new Date(2026, 10, 20, 12), firstReleaseDate: "2004-03-03", streamDate: "2026-11-10" });
    expect(activityNote(e, "recent", "2026-11-28")).toBe("★ 4.5 · Watched Nov 26");
    expect(activityNote(e, "rated", "2026-11-28")).toBe("★ 4.5 · Rated Nov 27");
    expect(activityNote(e, "added", "2026-11-28")).toBe("★ 4.5 · Added Nov 20");
    expect(activityNote(e, "release", "2026-11-28")).toBe("★ 4.5 · Released 2004");
    expect(activityNote(e, "streaming", "2026-11-28")).toBe("★ 4.5 · Streaming since Nov 10");
    expect(activityNote({ ...e, rating: null }, "rating", "2026-11-28")).toBe("Watched Nov 26");
    expect(activityNote({ ...e, rating: null, ratedAt: null }, "rated", "2026-11-28")).toBe("Watched Nov 26");
  });
  it("notes by shelf, and for shows", () => {
    const base = { statusChangedAt: new Date(2026, 10, 5, 12), addedAt: new Date(2026, 10, 1, 12) };
    expect(activityNote(title({ ...base, status: "want_to_watch" }), "recent", "2026-11-28")).toBe("Added Nov 1");
    expect(activityNote(title({ ...base, status: "watching" }), "recent", "2026-11-28")).toBe("Started Nov 5");
    expect(activityNote(title({ ...base, status: "stopped", mediaType: "tv" }), "recent", "2026-11-28")).toBe("Stopped Nov 5");
    expect(activityNote(title({ ...base, mediaType: "tv", streamDate: "2026-12-05" }), "streaming", "2026-11-28")).toBe("New season Dec 5");
    expect(activityNote(title({ ...base, mediaType: "tv", streamDate: null }), "streaming", "2026-11-28")).toBe("No date yet");
    expect(activityNote(title({ ...base, streamDate: null }), "streaming", "2026-11-28")).toBe("Not streaming yet");
    expect(activityNote(title({ ...base, streamDate: "2026-12-05" }), "streaming", "2026-11-28")).toBe("Streaming Dec 5");
  });
});
