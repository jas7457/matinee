import { describe, expect, it } from "vitest";
import { mapSaService, pickWatchUrl, tmdbWatchUrl, toWatchLinkRows, type SaStreamingOption } from "./watch-links";

const opt = (service: string, type: string, link: string, addon?: { id: string; name: string }): SaStreamingOption => ({
  service: { id: service },
  type,
  link,
  ...(addon ? { addon } : {}),
});

describe("mapSaService", () => {
  it("maps their service ids onto our keys", () => {
    expect(mapSaService(opt("netflix", "subscription", "x"))).toMatchObject({ key: "netflix", type: "flatrate" });
    expect(mapSaService(opt("disney", "subscription", "x"))?.key).toBe("disney-plus");
    expect(mapSaService(opt("hbo", "subscription", "x"))?.key).toBe("hbo-max");
    expect(mapSaService(opt("plutotv", "free", "x"))).toMatchObject({ key: "pluto-tv", type: "free" });
    expect(mapSaService(opt("criterion", "subscription", "x"))?.key).toBe("criterion-channel");
  });
  it("splits Prime and Apple by how you watch", () => {
    expect(mapSaService(opt("prime", "subscription", "x"))?.key).toBe("prime-video");
    expect(mapSaService(opt("prime", "free", "x"))?.key).toBe("prime-video");
    expect(mapSaService(opt("prime", "rent", "x"))).toMatchObject({ key: "amazon-video", type: "rent" });
    expect(mapSaService(opt("prime", "buy", "x"))?.key).toBe("amazon-video");
    expect(mapSaService(opt("apple", "subscription", "x"))?.key).toBe("apple-tv");
    expect(mapSaService(opt("apple", "buy", "x"))?.key).toBe("apple-tv-store");
    expect(mapSaService(opt("apple", "rent", "x"))?.key).toBe("apple-tv-store");
  });
  it("maps add-on channels to the channel itself", () => {
    expect(mapSaService(opt("prime", "addon", "x", { id: "hbomaxus", name: "HBO Max" }))).toEqual({ key: "hbo-max", type: "flatrate", viaAddon: true });
    expect(mapSaService(opt("hulu", "addon", "x", { id: "max", name: "HBO Max" }))?.key).toBe("hbo-max");
    expect(mapSaService(opt("prime", "addon", "x", { id: "peacockus", name: "Peacock Premium Plus" }))?.key).toBe("peacock");
    expect(mapSaService(opt("prime", "addon", "x", { id: "paramountpremium", name: "Paramount+" }))?.key).toBe("paramount-plus");
    expect(mapSaService(opt("hulu", "addon", "x", { id: "showtime", name: "Paramount+ with Showtime" }))?.key).toBe("paramount-plus");
    expect(mapSaService(opt("prime", "addon", "x", { id: "epix", name: "MGM+" }))?.key).toBe("mgm-plus");
    expect(mapSaService(opt("roku", "addon", "x", { id: "appletv", name: "Apple TV" }))?.key).toBe("apple-tv");
    expect(mapSaService(opt("prime", "addon", "x", { id: "discoveryplus", name: "discovery+" }))?.key).toBe("discovery-plus");
  });
  it("keeps unknown services under a slug and skips junk", () => {
    expect(mapSaService({ service: { id: "newthing", name: "New Thing+" }, type: "subscription" })?.key).toBe("new-thing-plus");
    expect(mapSaService({ service: { id: "newthing" }, type: "subscription" })?.key).toBe("newthing");
    expect(mapSaService(opt("netflix", "weird", "x"))).toBeNull();
    expect(mapSaService(opt("prime", "addon", "x"))).toBeNull(); // add-on without an add-on object
  });
});

describe("toWatchLinkRows", () => {
  it("prefers a direct offer over the same service via an add-on", () => {
    const rows = toWatchLinkRows([
      opt("prime", "addon", "https://amazon/hbo", { id: "hbomaxus", name: "HBO Max" }),
      opt("hbo", "subscription", "https://play.hbomax.com/movie"),
    ]);
    expect(rows).toEqual([{ serviceKey: "hbo-max", type: "flatrate", link: "https://play.hbomax.com/movie", videoLink: null }]);
    // order doesn't matter
    expect(toWatchLinkRows([opt("hbo", "subscription", "https://direct"), opt("prime", "addon", "https://amazon/hbo", { id: "hbomaxus", name: "HBO Max" })])[0].link).toBe("https://direct");
  });
  it("keeps one row per service and type, and every type", () => {
    const rows = toWatchLinkRows([
      opt("prime", "rent", "https://amazon/rent"),
      opt("prime", "buy", "https://amazon/buy"),
      opt("prime", "subscription", "https://amazon/sub"),
      opt("peacock", "subscription", "https://peacock/a"),
      opt("peacock", "free", "https://peacock/b"),
      opt("peacock", "subscription", "https://peacock/dup"),
    ]);
    expect(rows.map((r) => `${r.serviceKey}:${r.type}:${r.link}`).sort()).toEqual([
      "amazon-video:buy:https://amazon/buy",
      "amazon-video:rent:https://amazon/rent",
      "peacock:flatrate:https://peacock/a",
      "peacock:free:https://peacock/b",
      "prime-video:flatrate:https://amazon/sub",
    ]);
  });
  it("keeps the video link, drops options without a usable link, tolerates nothing", () => {
    expect(toWatchLinkRows([{ ...opt("netflix", "subscription", "https://www.netflix.com/title/1"), videoLink: "https://www.netflix.com/watch/1" }])[0].videoLink).toBe("https://www.netflix.com/watch/1");
    expect(toWatchLinkRows([{ service: { id: "netflix" }, type: "subscription" }, opt("hulu", "subscription", "javascript:alert(1)")])).toEqual([]);
    expect(toWatchLinkRows(undefined)).toEqual([]);
  });
});

describe("pickWatchUrl", () => {
  const links = [
    { type: "buy", link: "https://s/buy" },
    { type: "rent", link: "https://s/rent" },
    { type: "flatrate", link: "https://s/sub" },
  ];
  it("prefers the link of the matching type", () => {
    expect(pickWatchUrl(links, "rent", 5)).toEqual({ url: "https://s/rent", direct: true });
    expect(pickWatchUrl(links, "flatrate", 5).url).toBe("https://s/sub");
    expect(pickWatchUrl([{ type: "free", link: "https://s/free" }], "ads", 5).url).toBe("https://s/free");
  });
  it("else any link for the service, subscription first", () => {
    expect(pickWatchUrl(links.slice(0, 2), "free", 5).url).toBe("https://s/rent");
    expect(pickWatchUrl(links, "free", 5).url).toBe("https://s/sub");
  });
  it("falls back to TMDB's where-to-watch page", () => {
    expect(pickWatchUrl(undefined, "flatrate", 1595124)).toEqual({ url: "https://www.themoviedb.org/movie/1595124/watch?locale=US", direct: false });
    expect(pickWatchUrl([], "buy", 7).url).toBe(tmdbWatchUrl(7));
  });
});
