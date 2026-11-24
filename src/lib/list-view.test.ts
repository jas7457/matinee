import { describe, expect, it } from "vitest";
import { applyListView, DEFAULT_LIST_PARAMS, fold, genreCounts, listQuery, LIST_PAGE, parseListParams, ranksOf, type ListViewParams, type ViewCtx, type ViewEntry } from "./list-view";
import type { MovieItem } from "./movies-query";

const sc = (value: number | null, faded = false) => ({ value, count: value === null ? null : 100, faded });
let n = 0;
function entry(o: { id: number; title: string; rt?: number | null; rtFaded?: boolean; pop?: number | null; imdb?: number | null; runtime?: number | null; genres?: string[]; svc?: string[]; year?: number | null; pos?: number; added?: string; note?: string | null }): ViewEntry {
  n++;
  const movie = {
    tmdbId: o.id,
    title: o.title,
    runtime: o.runtime === undefined ? 100 : o.runtime,
    genres: o.genres ?? [],
    tomatometer: sc(o.rt ?? null, o.rtFaded),
    popcornmeter: sc(o.pop ?? null),
    imdb: sc(o.imdb ?? null),
    where: o.svc?.length ? [{ type: "stream", services: o.svc.map((key) => ({ key, name: key, logoPath: null, url: "", direct: false })) }] : [],
  } as unknown as MovieItem;
  return {
    tmdbId: o.id,
    position: o.pos ?? n,
    addedAt: o.added ?? `2026-01-${String(10 + (o.pos ?? n)).padStart(2, "0")}T00:00:00Z`,
    note: o.note ?? null,
    firstReleaseDate: o.year === null ? null : `${o.year ?? 2020}-06-01`,
    sortTitle: o.title.toLowerCase().replace(/^(the|a|an) /, ""),
    movie,
  };
}
const ctx = (over: Partial<ViewCtx> = {}): ViewCtx => ({ myServices: [], watched: new Set(), thisYear: 2026, ...over });
const P = (o: Partial<ListViewParams> = {}): ListViewParams => ({ ...DEFAULT_LIST_PARAMS, ...o });
const ids = (e: ViewEntry[]) => e.map((x) => x.tmdbId);

const A = entry({ id: 1, title: "The Alpha", rt: 90, pop: 70, imdb: 7.5, runtime: 120, genres: ["Drama"], svc: ["netflix"], year: 2024, pos: 3, added: "2026-03-01T00:00:00Z" });
const B = entry({ id: 2, title: "Bravo", rt: 60, pop: 95, imdb: 8.1, runtime: 90, genres: ["Comedy", "Drama"], svc: ["max", "netflix"], year: 2018, pos: 1, added: "2026-01-01T00:00:00Z" });
const C = entry({ id: 3, title: "Amélie", rt: null, pop: 80, imdb: null, runtime: null, genres: ["Comedy"], svc: [], year: 2001, pos: 2, added: "2026-02-01T00:00:00Z", note: "French classic" });
const D = entry({ id: 4, title: "Delta", rt: 75, rtFaded: true, pop: null, imdb: 6, runtime: 150, genres: ["Horror"], svc: ["max"], year: null, pos: 4, added: "2026-04-01T00:00:00Z" });
const ALL = [A, B, C, D];

describe("sorting", () => {
  it("list order is position (then date added); input order doesn't matter", () => {
    expect(ids(applyListView([D, A, C, B], P(), ctx()))).toEqual([2, 3, 1, 4]);
  });
  it("date added: newest first", () => expect(ids(applyListView(ALL, P({ sort: "added" }), ctx()))).toEqual([4, 1, 3, 2]));
  it("Tomatometer: best first; missing and faded (too few reviews) scores last in list order", () => {
    expect(ids(applyListView(ALL, P({ sort: "rt" }), ctx()))).toEqual([1, 2, 3, 4]);
  });
  it("Popcornmeter and IMDb: missing last", () => {
    expect(ids(applyListView(ALL, P({ sort: "pop" }), ctx()))).toEqual([2, 3, 1, 4]);
    expect(ids(applyListView(ALL, P({ sort: "imdb" }), ctx()))).toEqual([2, 1, 4, 3]);
  });
  it("newest release: unknown date last", () => expect(ids(applyListView(ALL, P({ sort: "newest" }), ctx()))).toEqual([1, 2, 3, 4]));
  it("runtime: shortest / longest, unknown last", () => {
    expect(ids(applyListView(ALL, P({ sort: "short" }), ctx()))).toEqual([2, 1, 4, 3]);
    expect(ids(applyListView(ALL, P({ sort: "long" }), ctx()))).toEqual([4, 1, 2, 3]);
  });
  it("title A–Z ignores a leading article", () => expect(ids(applyListView(ALL, P({ sort: "title" }), ctx()))).toEqual([1, 3, 2, 4]));
  it("ties keep list order", () => {
    const x = entry({ id: 10, title: "X", rt: 80, pos: 2 });
    const y = entry({ id: 11, title: "Y", rt: 80, pos: 1 });
    expect(ids(applyListView([x, y], P({ sort: "rt" }), ctx()))).toEqual([11, 10]);
  });
});

describe("filters", () => {
  it("genre: any of the picked genres", () => {
    expect(ids(applyListView(ALL, P({ genres: ["Comedy"] }), ctx()))).toEqual([2, 3]);
    expect(ids(applyListView(ALL, P({ genres: ["Horror", "Drama"] }), ctx()))).toEqual([2, 1, 4]);
  });
  it("on my services: needs services chosen, then any of them", () => {
    expect(ids(applyListView(ALL, P({ mine: true }), ctx({ myServices: ["netflix"] })))).toEqual([2, 1]);
    expect(ids(applyListView(ALL, P({ mine: true }), ctx({ myServices: ["netflix", "max"] })))).toEqual([2, 1, 4]);
    expect(ids(applyListView(ALL, P({ mine: true }), ctx({ myServices: [] })))).toEqual([]);
  });
  it("released: year of first US release (presets resolve against this year; unknown dates drop out)", () => {
    expect(ids(applyListView(ALL, P({ released: "2018-2024" }), ctx()))).toEqual([2, 1]);
    expect(ids(applyListView(ALL, P({ released: "this-year" }), ctx()))).toEqual([]);
    expect(ids(applyListView(ALL, P({ released: "last-5" }), ctx()))).toEqual([1]);
    expect(ids(applyListView(ALL, P({ released: "2001" }), ctx()))).toEqual([3]);
  });
  it("length: at most N minutes; unknown runtime is out", () => {
    expect(ids(applyListView(ALL, P({ len: 120 }), ctx()))).toEqual([2, 1]);
  });
  it("watched / unwatched use the viewer's shelves", () => {
    const c = ctx({ watched: new Set([1, 3]) });
    expect(ids(applyListView(ALL, P({ watched: "watched" }), c))).toEqual([3, 1]);
    expect(ids(applyListView(ALL, P({ watched: "unwatched" }), c))).toEqual([2, 4]);
  });
  it("filters combine", () => {
    expect(ids(applyListView(ALL, P({ genres: ["Drama"], len: 120, mine: true }), ctx({ myServices: ["netflix"] })))).toEqual([2, 1]);
    expect(ids(applyListView(ALL, P({ genres: ["Drama"], watched: "unwatched" }), ctx({ watched: new Set([1]) })))).toEqual([2]);
  });
});

describe("search", () => {
  it("title, accent- and case-insensitive, every word must match; notes count", () => {
    expect(ids(applyListView(ALL, P({ q: "amelie" }), ctx()))).toEqual([3]);
    expect(ids(applyListView(ALL, P({ q: "ALPHA the" }), ctx()))).toEqual([1]);
    expect(ids(applyListView(ALL, P({ q: "french" }), ctx()))).toEqual([3]);
    expect(ids(applyListView(ALL, P({ q: "zzz" }), ctx()))).toEqual([]);
    expect(fold("Amélie — Poulain!")).toBe("amelie poulain");
  });
  it("search text is plain: punctuation is ignored (never a regex), html just doesn't match", () => {
    expect(ids(applyListView(ALL, P({ q: "(.*)" }), ctx()))).toEqual([2, 3, 1, 4]); // only punctuation = no search
    expect(ids(applyListView(ALL, P({ q: "al(.*)" }), ctx()))).toEqual([1]);
    expect(ids(applyListView(ALL, P({ q: "<script>" }), ctx()))).toEqual([]);
  });
});

describe("ranks and genre counts", () => {
  it("rank is the place in the whole list, whatever the filters", () => {
    const r = ranksOf(ALL);
    expect([r.get(2), r.get(3), r.get(1), r.get(4)]).toEqual([1, 2, 3, 4]);
    const filtered = applyListView(ALL, P({ genres: ["Drama"] }), ctx());
    expect(filtered.map((e) => r.get(e.tmdbId))).toEqual([1, 3]);
  });
  it("genre counts, most common first", () => {
    expect(genreCounts(ALL)).toEqual([{ name: "Comedy", count: 2 }, { name: "Drama", count: 2 }, { name: "Horror", count: 1 }]);
  });
});

describe("URL params", () => {
  it("parse junk safely", () => {
    expect(parseListParams({})).toEqual(DEFAULT_LIST_PARAMS);
    const p = parseListParams({ sort: "evil", q: "  a\u202E  b ", genres: "Drama,,Drama, Comedy ", mine: "1", released: "nope", len: "9999", watched: "0", view: "list", n: "99999" });
    expect(p).toMatchObject({ sort: "list", q: "a b", genres: ["Drama", "Comedy"], mine: true, released: "all", len: null, watched: "unwatched", view: "list", n: 1000 });
    expect(parseListParams({ sort: ["rt", "x"], n: "-5" })).toMatchObject({ sort: "rt", n: LIST_PAGE });
    expect(parseListParams({ q: "x".repeat(500) }).q).toHaveLength(80);
  });
  it("round-trips, writing only what differs from the default", () => {
    expect(listQuery(DEFAULT_LIST_PARAMS)).toBe("");
    const p = P({ sort: "rt", q: "hi", genres: ["Drama"], mine: true, released: "2000-2010", len: 105, watched: "watched", view: "list", n: 120 });
    expect(parseListParams(Object.fromEntries(new URLSearchParams(listQuery(p))))).toEqual(p);
  });
  it("is quick on 1,000 items", () => {
    const many = Array.from({ length: 1000 }, (_, i) => entry({ id: 1000 + i, title: `Movie ${i}`, rt: i % 100, genres: ["Drama"], runtime: 80 + (i % 90), year: 2000 + (i % 25) }));
    const t = performance.now();
    const out = applyListView(many, P({ sort: "rt", genres: ["Drama"], q: "movie 5", len: 150 }), ctx());
    expect(out.length).toBeGreaterThan(0);
    expect(performance.now() - t).toBeLessThan(250);
  });
});
