import { describe, expect, it } from "vitest";
import { imdbTitleUrl, letterboxdUrl, rottenTomatoesUrl } from "./outbound-links";
import { parseRatings, rtPath } from "./mdblist";

describe("outbound links are validated and built on the expected host", () => {
  it("good ids and paths", () => {
    expect(rottenTomatoesUrl("/m/jaws")).toBe("https://www.rottentomatoes.com/m/jaws");
    expect(rottenTomatoesUrl("/tv/severance/s02")).toBe("https://www.rottentomatoes.com/tv/severance/s02");
    expect(rottenTomatoesUrl("/m/1917")).toBe("https://www.rottentomatoes.com/m/1917");
    expect(imdbTitleUrl("tt0073195")).toBe("https://www.imdb.com/title/tt0073195/");
    expect(letterboxdUrl("tt0073195")).toBe("https://letterboxd.com/imdb/tt0073195/");
  });
  it("bad rtUrl values yield null (plain text)", () => {
    for (const bad of ["mailto:x@y.z", "//evil.com", "//evil.com/m/jaws", "https://evil.com/m/jaws", "/\\evil.com", "/m/", "/m", "/x/jaws", "/m/jaws?x=1", "/m/jaws#a", "/m/ja ws", "/m/../etc", "javascript:alert(1)", "", null, undefined])
      expect(rottenTomatoesUrl(bad as string), String(bad)).toBeNull();
  });
  it("bad imdb ids yield null", () => {
    for (const bad of ["", "tt12", "nm0000123", "tt0073195/../x", "tt0073195?x", "TT0073195", "tt1234567890123", "javascript:1", null, undefined]) {
      expect(imdbTitleUrl(bad as string), String(bad)).toBeNull();
      expect(letterboxdUrl(bad as string), String(bad)).toBeNull();
    }
  });
  it("MDBList's url is reduced to a safe RT path or dropped at parse time", () => {
    expect(rtPath("https://www.rottentomatoes.com/m/jaws/")).toBe("/m/jaws");
    expect(rtPath("/tv/severance")).toBe("/tv/severance");
    for (const bad of ["//evil.com", "mailto:a@b.c", "https://evil.com/m/jaws", "https://rottentomatoes.com.evil.com/m/jaws", "ftp://www.rottentomatoes.com/m/jaws", "/\\evil.com", "https://www.rottentomatoes.com/", null]) expect(rtPath(bad), String(bad)).toBeNull();
    expect(parseRatings([{ source: "tomatoes", score: 90, url: "//evil.com" }]).rtUrl).toBeNull();
    expect(parseRatings([{ source: "tomatoes", score: 90, url: "https://www.rottentomatoes.com/m/jaws" }]).rtUrl).toBe("/m/jaws");
  });
});
