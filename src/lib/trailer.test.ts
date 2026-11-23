import { describe, expect, it } from "vitest";
import { embedUrl, isYoutubeKey, pickTrailerKey, type TmdbVideo } from "./trailer";

const v = (key: string, type: string, o: Partial<TmdbVideo> = {}): TmdbVideo => ({ key, site: "YouTube", type, ...o });

describe("pickTrailerKey", () => {
  it("prefers an official Trailer, then any Trailer, then a Teaser", () => {
    expect(pickTrailerKey([v("teaser12345", "Teaser"), v("plain123456", "Trailer"), v("official1234", "Trailer", { official: true })])).toBe("official1234");
    expect(pickTrailerKey([v("teaser12345", "Teaser"), v("plain123456", "Trailer")])).toBe("plain123456");
    expect(pickTrailerKey([v("clip1234567", "Clip"), v("teaser12345", "Teaser")])).toBe("teaser12345");
  });
  it("ignores non-YouTube sites, other types and malformed keys", () => {
    expect(pickTrailerKey([{ key: "abcdefghijk", site: "Vimeo", type: "Trailer" }])).toBeNull();
    expect(pickTrailerKey([v("clip1234567", "Featurette")])).toBeNull();
    expect(pickTrailerKey([v("bad key&x=1", "Trailer")])).toBeNull();
    expect(pickTrailerKey([])).toBeNull();
    expect(pickTrailerKey(undefined)).toBeNull();
  });
});

describe("embed", () => {
  it("validates keys and builds the privacy-enhanced autoplay URL", () => {
    expect(isYoutubeKey("dQw4w9WgXcQ")).toBe(true);
    expect(isYoutubeKey("a/b")).toBe(false);
    expect(isYoutubeKey(null)).toBe(false);
    expect(embedUrl("dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&modestbranding=1&playsinline=1");
  });
});
