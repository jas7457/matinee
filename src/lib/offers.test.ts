import { describe, expect, it } from "vitest";
import { mergeOffers, offerLabel } from "./offers";
import type { WhereGroup } from "./movies-query";

const svc = (key: string, direct = true) => ({ key, name: key.toUpperCase(), logoPath: null, url: `https://x/${key}${direct ? "" : "?tmdb"}`, direct });

const where: WhereGroup[] = [
  { type: "stream", services: [svc("netflix"), svc("hulu")] },
  { type: "free", services: [svc("tubi")] },
  { type: "rent", services: [svc("amazon-video", false), svc("apple-tv-store"), svc("netflix")] },
  { type: "buy", services: [svc("amazon-video"), svc("apple-tv-store"), svc("youtube")] },
];

describe("offerLabel", () => {
  it("subscription and free beat pay-per-title; rent + buy read as one", () => {
    expect(offerLabel(["stream", "rent"])).toBe("Subscription");
    expect(offerLabel(["free", "buy"])).toBe("Free");
    expect(offerLabel(["rent", "buy"])).toBe("Rent · Buy");
    expect(offerLabel(["rent"])).toBe("Rent");
    expect(offerLabel(["buy"])).toBe("Buy");
  });
});

describe("mergeOffers", () => {
  it("one row per service, in the order they first appear", () => {
    const o = mergeOffers(where);
    expect(o.map((x) => x.key)).toEqual(["netflix", "hulu", "tubi", "amazon-video", "apple-tv-store", "youtube"]);
    expect(o.map((x) => x.label)).toEqual(["Subscription", "Subscription", "Free", "Rent · Buy", "Rent · Buy", "Buy"]);
  });
  it("keeps every way to watch and prefers a direct link over the TMDB fallback", () => {
    const amazon = mergeOffers(where).find((x) => x.key === "amazon-video")!;
    expect(amazon.kinds).toEqual(["rent", "buy"]);
    expect(amazon.direct).toBe(true);
    expect(amazon.url).toBe("https://x/amazon-video");
  });
  it("services the user picked come first, the rest keep their order", () => {
    const o = mergeOffers(where, ["youtube", "hulu"]);
    expect(o.map((x) => x.key)).toEqual(["hulu", "youtube", "netflix", "tubi", "amazon-video", "apple-tv-store"]);
  });
  it("nothing to watch → no rows", () => {
    expect(mergeOffers([])).toEqual([]);
    expect(mergeOffers([{ type: "rent", services: [] }])).toEqual([]);
  });
});
