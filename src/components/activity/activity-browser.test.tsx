import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseActivityParams, type ActivityParams, type ActivityTitle } from "@/lib/activity-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/db", () => ({ db: {} }));
const watchedAmong = vi.fn(async () => new Set<number>());
const getProgressLines = vi.fn(async () => new Map());
const getTitleStates = vi.fn(async () => ({}));
vi.mock("@/lib/lists", () => ({ watchedAmong: (...a: unknown[]) => (watchedAmong as (...x: unknown[]) => unknown)(...a) }));
vi.mock("@/lib/tv-ui-queries", () => ({ getProgressLines: (...a: unknown[]) => (getProgressLines as (...x: unknown[]) => unknown)(...a) }));
vi.mock("@/lib/titles", () => ({ getTitleStates: (...a: unknown[]) => (getTitleStates as (...x: unknown[]) => unknown)(...a) }));
const score = { value: null, count: null, faded: false };
// Card data the browser hydrates for the shown titles: a movie (or a show) with just what the cards read.
vi.mock("@/lib/activity", () => ({
  loadActivity: vi.fn(),
  hydrateActivity: vi.fn(async (_db: unknown, rows: ActivityTitle[]) =>
    rows.map((r) => {
      const base = { tmdbId: r.tmdbId, posterPath: null, posterColor: null, backdropPath: null, trailerKey: null, overview: null, genres: [], tomatometer: score, popcornmeter: score, imdb: score, where: [], soon: null };
      return r.mediaType === "tv"
        ? { ...r, movie: { ...base, title: r.title }, show: { ...base, name: r.title, chip: "S3", sub: "3 seasons", years: "2022–", status: null, seasons: 3, episodes: 30, episodeRunTime: 45 } }
        : { ...r, movie: { ...base, title: r.title, runtime: 100, homeLabel: "Nov 1", theatersLabel: "", atHome: false, usTheatricalDate: null, homeReleaseDate: null } };
    }),
  ),
}));

import { ActivityBrowser } from "./activity-browser";

let n = 0;
const row = (over: Partial<ActivityTitle> = {}): ActivityTitle => {
  const id = over.tmdbId ?? ++n;
  const mediaType = over.mediaType ?? "movie";
  return {
    key: mediaType === "tv" ? -id : id,
    mediaType,
    tmdbId: id,
    status: "want_to_watch",
    addedAt: new Date(Date.UTC(2026, 0, 1, 15)),
    statusChangedAt: new Date(Date.UTC(2026, 0, 10, 15)),
    watchedAt: null,
    rating: null,
    ratedAt: null,
    hasReview: false,
    title: `Title ${id}`,
    genres: [],
    runtime: 100,
    tomatometer: null,
    popcornmeter: null,
    imdb: null,
    serviceKeys: null,
    firstReleaseDate: "2020-01-01",
    sortTitle: `title ${id}`,
    streamDate: null,
    nowStreaming: false,
    ...over,
  };
};
const prefs = {} as never;
const LIB = { path: "/library", hash: "shelves", defaultShelf: "want_to_watch" as const };
const PROF = { path: "/u/sam", defaultShelf: "watched" as const };

type Opts = { rows: ActivityTitle[]; ownerId?: string; q?: Record<string, string>; base?: typeof LIB | typeof PROF; params?: ActivityParams };
async function html({ rows, ownerId = "me", q = {}, base = LIB, params }: Opts) {
  const p = params ?? parseActivityParams(q, base.defaultShelf);
  const el = await ActivityBrowser({ rows, ownerId, ownerName: "Sam", viewerId: "me", prefs, params: p, base, country: "US" });
  return renderToStaticMarkup(createElement("div", null, el));
}

beforeEach(() => {
  n = 0;
  vi.clearAllMocks();
  watchedAmong.mockImplementation(async () => new Set<number>());
  getProgressLines.mockImplementation(async () => new Map());
  getTitleStates.mockImplementation(async () => ({}));
});

const streamingRows = () => [row({ tmdbId: 1, nowStreaming: true }), row({ tmdbId: 2 }), row({ tmdbId: 3, mediaType: "tv", status: "watching", title: "The Bear" })];
const lines = () => new Map([[3, { season: 3, watched: 4, aired: 10, totalAired: 30, totalWatched: 14, pct: 47, complete: false }]]);

describe("ActivityBrowser: my shelves vs a friend's", () => {
  it("mine: Now streaming chip and count on Want to watch, TV progress line and bar on Watching, state without extra queries", async () => {
    getProgressLines.mockImplementation(async () => lines());
    const h = await html({ rows: streamingRows() });
    expect(h).toContain("Now streaming");
    expect(h).toMatch(/<b[^>]*>1<\/b> now streaming/);
    const w = await html({ rows: streamingRows(), q: { shelf: "watching" } });
    expect(w).toContain("S3 · 4 of 10");
    expect(w).toContain('aria-label="47% watched"');
    expect(getTitleStates).not.toHaveBeenCalled(); // my own rows are the bookmark states
    expect(getProgressLines).toHaveBeenCalled();
  });

  it("a friend's: no now-streaming chip or count (even if a row said so), no progress, my bookmark states come from my own shelves", async () => {
    getProgressLines.mockImplementation(async () => lines());
    const rows = streamingRows();
    const h = await html({ rows, ownerId: "sam", base: PROF, q: { shelf: "want" } });
    expect(h).not.toContain("Now streaming");
    expect(h).not.toMatch(/now streaming/i);
    expect(h).not.toContain("Not streaming yet");
    const w = await html({ rows, ownerId: "sam", base: PROF, q: { shelf: "watching" } });
    expect(w).not.toContain("% watched");
    expect(w).not.toContain("of 10");
    expect(w).toContain("Started Jan 10"); // the date note, not the progress line
    expect(getProgressLines).not.toHaveBeenCalled();
    expect(getTitleStates).toHaveBeenCalled();
    expect(h).toContain("Seen by me"); // only a friend's shelves
  });

  it("'Seen by me' means nothing on my own shelves: a crafted ?seen= is ignored (no filter, no lookup, no pill)", async () => {
    const h = await html({ rows: streamingRows(), q: { seen: "unseen" } });
    expect(h).not.toContain("Seen by me");
    expect(h).toContain("Title 1");
    expect(h).toContain("Title 2");
    expect(watchedAmong).not.toHaveBeenCalled();
    expect(h).not.toContain("seen=");
    // a friend's, on the other hand, does look it up and filter
    watchedAmong.mockImplementation(async () => new Set([1]));
    const f = await html({ rows: streamingRows(), ownerId: "sam", base: PROF, q: { shelf: "all", seen: "unseen" } });
    expect(watchedAmong).toHaveBeenCalled();
    expect(f).not.toContain("Title 1");
    expect(f).toContain("Title 2");
  });
});

describe("ActivityBrowser: paging and empty states", () => {
  it("shows 60 and a Show more link that asks for 60 more, with how many are left", async () => {
    const rows = Array.from({ length: 70 }, (_, i) => row({ tmdbId: i + 1 }));
    const h = await html({ rows });
    expect(h.match(/data-preview=/g)).toHaveLength(60);
    expect(h).toContain("Show more");
    expect(h).toContain('href="/library?n=120#shelves"');
    expect(h).toContain("10 left");
    const all = await html({ rows, q: { n: "120" } });
    expect(all.match(/data-preview=/g)).toHaveLength(70);
    expect(all).not.toContain("Show more");
  });

  it("an empty shelf: mine says what to do, a friend's says who hasn't added anything; no toolbar when there is nothing at all", async () => {
    const mine = await html({ rows: [] });
    expect(mine).toContain("Nothing to watch yet");
    expect(mine).toContain("Find a movie");
    expect(mine).not.toContain('role="toolbar"');
    const theirs = await html({ rows: [], ownerId: "sam", base: PROF });
    expect(theirs).toContain("Nothing on Watched");
    expect(theirs).toContain("Sam hasn’t added any titles here yet.");
    expect(theirs).not.toContain("Find a movie");
  });

  it("filters that match nothing: 'No titles match' with Reset filters (not the empty-shelf copy)", async () => {
    const h = await html({ rows: streamingRows(), q: { q: "zzz" } });
    expect(h).toContain("No titles match");
    expect(h).toContain("Reset filters");
    expect(h).not.toContain("Nothing to watch yet");
    expect(h).toContain('role="toolbar"');
  });
});

describe("ActivityBrowser: the Rating filter survives a shelf switch", () => {
  const rated = (): ActivityTitle[] => [row({ tmdbId: 1, status: "watched", rating: 16 }), row({ tmdbId: 2, status: "want_to_watch", rating: 12 })];
  it("Ratings shortcut → Want to watch keeps rating=rated in the link, drops the sort that doesn't fit, and the Rating pill is still there to clear it", async () => {
    const h = await html({ rows: rated(), q: { shelf: "all", rating: "rated", sort: "rated" } });
    const want = h.match(/href="([^"]*)"[^>]*>Want to watch/)![1].replace(/&amp;/g, "&");
    expect(want).toBe("/library?rating=rated#shelves");
    const sp = Object.fromEntries(new URLSearchParams(want.replace(/^[^?]*\?/, "").replace(/#.*/, "")));
    const onWant = await html({ rows: rated(), params: parseActivityParams(sp, "want_to_watch") });
    expect(onWant).toContain("Rating: Rated");
    expect(onWant).toContain("Title 2");
    expect(onWant).not.toContain("Title 1");
    // with no rating filter the pill stays hidden on Want to watch
    expect(await html({ rows: rated() })).not.toContain("Rating: ");
  });
});
