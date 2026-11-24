import { describe, expect, it } from "vitest";
import { friendsLine, parsePreviewId, summarizeFriends } from "./preview";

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
    expect(friendsLine(f)).toBe("Sarah and 2 friends · avg ★ 4.2");
    expect(friendsLine(summarizeFriends([e("Sarah", "watched", 18), e("Tom", "watched", 16)], { stars: 4.25, count: 2 }))).toBe("Sarah and Tom · avg ★ 4.3");
  });
  it("one rating has no average", () => {
    expect(friendsLine(summarizeFriends([e("Sarah", "watched", 20)], null))).toBe("Sarah rated it");
  });
  it("friends who only shelved it", () => {
    expect(friendsLine(summarizeFriends([e("Sarah", "want_to_watch", null)], null))).toBe("Sarah wants to watch it");
    expect(friendsLine(summarizeFriends([e("Sarah", "want_to_watch", null), e("Tom", "want_to_watch", null), e("Ann", "want_to_watch", null)], null))).toBe("Sarah and 2 friends want to watch it");
    expect(friendsLine(summarizeFriends([e("Sarah", "watching", null)], null))).toBe("Sarah has it on a shelf");
  });
  it("only carries first names and numbers (no handles, emails or ids)", () => {
    const f = summarizeFriends([{ ...e("Sarah Chen", "watched", 18), handle: "sarah", email: "s@x.example" } as never], null)!;
    expect(Object.keys(f).sort()).toEqual(["allWant", "average", "names", "ratedCount", "shelvedCount"]);
    expect(JSON.stringify(f)).not.toMatch(/sarah_|x\.example|Chen/);
  });
});
