import { describe, expect, it } from "vitest";
import { buildFilmography } from "./person";
import {
  mapPool,
  offersToWhere,
  pickTonight,
  providerIdsForServices,
  resolveWatchScope,
  streamingItem,
  usStreamOffers,
  type StreamingMovie,
} from "./person-watch";
import type { MovieItem } from "./movies-query";

describe("providerIdsForServices", () => {
  it("maps a service key to all of its TMDB providers", () => {
    expect(providerIdsForServices(["netflix"])).toEqual([8, 1796]);
    expect(providerIdsForServices(["netflix", "hulu"])).toEqual([8, 15, 1796]);
    expect(providerIdsForServices(["prime-video"])).toEqual([9, 119, 2100]);
  });
  it("adds providers the sync stored for a service (name-matched services have no ids in SERVICES)", () => {
    const known = [{ id: 526, serviceKey: "amc-plus" }, { id: 8, serviceKey: "netflix" }, { id: 99, serviceKey: "other" }, { id: 5, serviceKey: null }];
    expect(providerIdsForServices(["amc-plus", "netflix"], known)).toEqual([8, 526, 1796]);
  });
  it("ignores unknown keys, dedupes", () => {
    expect(providerIdsForServices(["nope"])).toEqual([]);
    expect(providerIdsForServices(["hulu", "hulu"])).toEqual([15]);
    expect(providerIdsForServices([])).toEqual([]);
  });
});

describe("resolveWatchScope (the services rule)", () => {
  it("saved services: filter to them, and offer to widen", () => {
    const s = resolveWatchScope(["netflix", "hulu"], [], false);
    expect(s).toEqual({ keys: ["netflix", "hulu"], providerIds: [8, 15, 1796], canWiden: true });
  });
  it("saved services + ?all=1: everything that streams, toggle stays", () => {
    expect(resolveWatchScope(["netflix"], [], true)).toEqual({ keys: [], providerIds: [], canWiden: true });
  });
  it("no services (signed out, or none saved): everything that streams, no toggle", () => {
    expect(resolveWatchScope([], [], false)).toEqual({ keys: [], providerIds: [], canWiden: false });
    expect(resolveWatchScope([], [], true)).toEqual({ keys: [], providerIds: [], canWiden: false });
  });
  it("services we can't map to TMDB providers count as none", () => {
    expect(resolveWatchScope(["mystery"], [], false)).toEqual({ keys: [], providerIds: [], canWiden: false });
  });
  it("dedupes keys", () => {
    expect(resolveWatchScope(["hulu", "hulu"], [], false).keys).toEqual(["hulu"]);
  });
});

describe("pickTonight", () => {
  const g = buildFilmography(
    [
      { id: 1, title: "A", release_date: "2020-01-01", character: "X" },
      { id: 2, title: "Doc", release_date: "2019-01-01", character: "Self", genre_ids: [99] },
      { id: 3, title: "C", release_date: "2018-01-01", character: "Y" },
    ],
    [],
  );
  const hits = [1, 2, 3, 3, 4].map((id) => ({ id, title: `T${id}` }));
  it("drops appearances and duplicates, keeps order", () => {
    expect(pickTonight(hits, g).map((h) => h.id)).toEqual([1, 3, 4]);
  });
  it("strict: only movies they're credited on (discover also matches 'thanks' and other crew)", () => {
    expect(pickTonight(hits, g, { strict: true }).map((h) => h.id)).toEqual([1, 3]);
  });
  it("caps the list", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: i + 10, title: "x" }));
    expect(pickTonight(many, [])).toHaveLength(24);
    expect(pickTonight(many, [], { max: 5 })).toHaveLength(5);
  });
});

describe("mapPool", () => {
  it("never runs more than `limit` at once and keeps the order", async () => {
    let live = 0;
    let peak = 0;
    const out = await mapPool([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async (n) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
    expect(peak).toBe(3);
  });
  it("handles an empty list", async () => {
    expect(await mapPool([], 6, async (x) => x)).toEqual([]);
  });
});

describe("offers", () => {
  const region = {
    flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg" }, { provider_id: 1796, provider_name: "Netflix Standard with Ads", logo_path: "/n2.jpg" }],
    ads: [{ provider_id: 300, provider_name: "Pluto TV", logo_path: "/p.jpg" }],
    free: [{ provider_id: 73, provider_name: "Tubi TV", logo_path: "/t.jpg" }],
    rent: [{ provider_id: 2, provider_name: "Apple TV" }],
    buy: [{ provider_id: 3, provider_name: "Google Play Movies" }],
  };
  it("keeps flatrate / free / ads and ignores rent and buy", () => {
    const o = usStreamOffers(region);
    expect(o.map((x) => `${x.type}:${x.providerId}`)).toEqual(["flatrate:8", "flatrate:1796", "free:73", "ads:300"]);
    expect(usStreamOffers(undefined)).toEqual([]);
  });
  it("groups onto our service keys: two Netflix tiers are one service, free + ads are 'free'", () => {
    const where = offersToWhere(usStreamOffers(region), 603, new Map([["netflix", { name: "Netflix", logoPath: "/ours.jpg" }]]));
    expect(where.map((g) => g.type)).toEqual(["stream", "free"]);
    expect(where[0].services).toEqual([{ key: "netflix", name: "Netflix", logoPath: "/ours.jpg", url: "https://www.themoviedb.org/movie/603/watch?locale=US", direct: false }]);
    expect(where[1].services.map((s) => s.key)).toEqual(["pluto-tv", "tubi"]);
  });
  it("falls back to TMDB's logo when we have none", () => {
    const where = offersToWhere(usStreamOffers({ free: [{ provider_id: 73, provider_name: "Tubi TV", logo_path: "/t.jpg" }] }), 1);
    expect(where[0].services[0].logoPath).toBe("/t.jpg");
  });
});

describe("streamingItem", () => {
  const m: StreamingMovie = { id: 7, title: "Seven", releaseDate: "1995-09-22", posterPath: "/s.jpg", popularity: 5, offers: usStreamOffers({ flatrate: [{ provider_id: 15, provider_name: "Hulu" }] }) };
  const ours = { tmdbId: 7, title: "Seven", homeLabel: "3 days ago", where: [], imdb: { value: 8.6, count: 2000, faded: false } } as unknown as MovieItem;
  it("a movie we don't know: a plain TMDB card with the year and live offers", () => {
    const i = streamingItem(m, undefined, new Map());
    expect(i).toMatchObject({ tmdbId: 7, title: "Seven", posterPath: "/s.jpg", homeLabel: "1995" });
    expect(i.where[0].services.map((s) => s.key)).toEqual(["hulu"]);
    expect(i.imdb.value).toBeNull();
  });
  it("a movie we know: our scores, live offers only when we list no streaming service", () => {
    const i = streamingItem(m, ours, new Map());
    expect(i.imdb.value).toBe(8.6);
    expect(i.homeLabel).toBe("1995");
    expect(i.where[0].services[0].key).toBe("hulu");
    const direct = { ...ours, where: [{ type: "stream", services: [{ key: "netflix", name: "Netflix", logoPath: null, url: "https://netflix.com/x", direct: true }] }] } as unknown as MovieItem;
    expect(streamingItem(m, direct, new Map()).where[0].services[0].url).toBe("https://netflix.com/x");
    const withRent = { ...direct, where: [...direct.where, { type: "rent", services: [{ key: "apple-tv-store", name: "Apple TV Store", logoPath: null, url: "u", direct: true }] }] } as unknown as MovieItem;
    expect(streamingItem(m, withRent, new Map()).where.map((g) => g.type)).toEqual(["stream"]);
  });
  it("undated: TBA", () => {
    expect(streamingItem({ ...m, releaseDate: null }, undefined, new Map()).homeLabel).toBe("TBA");
  });
});

import { dropHidden, tonightShowIds } from "./person-watch";
import type { FilmographyEntry } from "./person";

describe("Watch tonight leaves out Not interested titles", () => {
  it("dropHidden removes the hidden ids (movies from TMDB's list), and is a no-op when nothing is hidden", () => {
    const hits = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(dropHidden(hits, new Set([2]))).toEqual([{ id: 1 }, { id: 3 }]);
    expect(dropHidden(hits, new Set())).toBe(hits);
    expect(dropHidden(hits, new Set([9]))).toEqual(hits);
  });
  it("tonightShowIds skips hidden shows (before the lookup)", () => {
    const show = (id: number) => ({ id, media: "tv", appearance: false, episodes: 30, jobs: [] }) as unknown as FilmographyEntry;
    const film = [show(10), show(11), { id: 12, media: "movie", appearance: false, episodes: null, jobs: [] } as unknown as FilmographyEntry];
    expect(tonightShowIds(film)).toEqual([10, 11]);
    expect(tonightShowIds(film, new Set([11]))).toEqual([10]);
  });
});
