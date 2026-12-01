import { describe, expect, it } from "vitest";
import { friendsLine, parsePreviewId, previewMeta, previewUrl, summarizeFriends, toPublicPreview } from "./preview";

describe("parsePreviewId", () => {
  it("accepts plain positive integers of up to 8 digits", () => {
    expect(parsePreviewId("550")).toBe(550);
    expect(parsePreviewId("99999999")).toBe(99_999_999);
    expect(parsePreviewId("007")).toBe(7);
  });
  it("rejects everything else", () => {
    for (const bad of ["", "0", "00", "-5", "1e3", "1.5", "12a", " 12", "123456789", "0x10", "١٢٣", "1%2F", undefined, null, 5])
      expect(parsePreviewId(bad), String(bad)).toBeNull();
  });
});

describe("friends summary", () => {
  const e = (name: string, status: string | null, rating: number | null) => ({ name, status, rating });
  it("nothing visible → nothing to say", () => {
    expect(summarizeFriends([], null)).toBeNull();
    expect(friendsLine(null)).toBeNull();
    expect(summarizeFriends([e("A", null, null)], null)).toBeNull();
  });
  it("friends who rated it, with the average from two ratings up", () => {
    const f = summarizeFriends([e("Sarah Chen", "watched", 18), e("Tom", "watched", 16), e("Ann", "watched", 17)], { stars: 4.2, count: 3 });
    expect(f).toMatchObject({ names: ["Sarah", "Tom"], ratedCount: 3, average: 4.2 });
    expect(friendsLine(f)).toBe("Sarah + 2 friends ★4.2");
    expect(friendsLine(summarizeFriends([e("Sarah", "watched", 18), e("Tom", "watched", 16)], { stars: 4.25, count: 2 }))).toBe("Sarah + Tom ★4.3");
  });
  it("one rating has no average", () => {
    expect(friendsLine(summarizeFriends([e("Sarah", "watched", 20)], null))).toBe("Sarah rated it");
  });
  it("friends who only shelved it", () => {
    expect(friendsLine(summarizeFriends([e("Sarah", "want_to_watch", null)], null))).toBe("Sarah wants to watch");
    expect(friendsLine(summarizeFriends([e("Sarah", "want_to_watch", null), e("Tom", "want_to_watch", null), e("Ann", "want_to_watch", null)], null))).toBe("Sarah + 2 friends want to watch");
    expect(friendsLine(summarizeFriends([e("Sarah", "watching", null)], null))).toBe("Sarah has it shelved");
  });
  it("only carries first names and numbers (no handles, emails or ids)", () => {
    const f = summarizeFriends([{ ...e("Sarah Chen", "watched", 18), handle: "sarah", email: "s@x.example" } as never], null)!;
    expect(Object.keys(f).sort()).toEqual(["allWant", "average", "names", "ratedCount", "shelvedCount"]);
    expect(JSON.stringify(f)).not.toMatch(/sarah_|x\.example|Chen/);
  });
});

describe("Hide ratings in the hover preview", () => {
  it("the public routes have no query for scores any more: the scores ride on the viewer's part", () => {
    expect(previewUrl(550)).toBe("/api/movie-preview/550");
    expect(previewUrl(-1396)).toBe("/api/show-preview/1396");
    expect(previewUrl(550, "/me")).toBe("/api/movie-preview/550/me");
  });
  it("toPublicPreview drops the scores", () => {
    const full = { id: 1, title: "X", meta: [], overview: null, backdropPath: null, posterPath: null, posterColor: null, scores: { tomatometer: { value: 1, count: 1 }, popcornmeter: { value: 1, count: 1 }, imdb: { value: 1, count: 1 } } };
    expect(toPublicPreview(full)).not.toHaveProperty("scores");
    expect(JSON.stringify(toPublicPreview(full))).not.toContain("tomatometer");
  });
  it("friends are named by shelf, with no rating, when their stars aren't sent", () => {
    // `getFriendsOnTitle(…, { hideRatings })` hands over entries with no rating and no average.
    const f = summarizeFriends([{ name: "Sam Lee", status: "watched", rating: null }], null);
    expect(f).toMatchObject({ ratedCount: 0, average: null });
    expect(friendsLine(f)).toBe("Sam has it shelved");
  });
});

describe("previewMeta: the viewer's own age rating in the shared meta line", () => {
  const pub = { meta: ["1999", "2h 19m", "Drama"], certifications: { US: "R", CA: "14A" }, certAt: 2 };
  it("puts the rating of the viewer's country after the year and runtime; never another country's", () => {
    expect(previewMeta(pub, "US")).toEqual(["1999", "2h 19m", "R", "Drama"]);
    expect(previewMeta(pub, "CA")).toEqual(["1999", "2h 19m", "14A", "Drama"]);
    expect(previewMeta(pub, "GB")).toEqual(["1999", "2h 19m", "Drama"]);
    expect(previewMeta({ meta: ["2022–present"], certifications: { CA: "18+" }, certAt: 0 }, "CA")).toEqual(["18+", "2022–present"]);
    expect(previewMeta({ meta: ["x"] }, "US")).toEqual(["x"]);
    expect(previewMeta({ meta: ["x"], certifications: { US: "R" }, certAt: 99 }, "US")).toEqual(["x", "R"]);
  });
});
