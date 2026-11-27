import { describe, expect, it } from "vitest";
import { EDIT_QUIET_MS, entryName, friendReviewText, isNewsWorthy, starsText } from "./friend-review";

describe("friend review copy (pure)", () => {
  it("stars: halves as glyphs, quarters as numbers", () => {
    expect(starsText(18)).toBe("★★★★½");
    expect(starsText(20)).toBe("★★★★★");
    expect(starsText(2)).toBe("½");
    expect(starsText(17)).toBe("4.25★");
  });
  it("names a title, a season and an episode", () => {
    expect(entryName({ kind: "movie", title: "Oppenheimer", label: null })).toBe("Oppenheimer");
    expect(entryName({ kind: "season", title: "The Bear", label: "Season 3" })).toBe("The Bear Season 3");
    expect(entryName({ kind: "episode", title: "The Bear", label: "S3 E7 · Forks" })).toBe("The Bear S3 E7");
  });
  it("one review reads like a sentence; several are bundled with the latest few named", () => {
    expect(friendReviewText(["Sarah"], [{ name: "The Bear S3 E7", rating: 18 }])).toEqual({ lead: "Sarah", rest: " reviewed The Bear S3 E7 ★★★★½" });
    expect(friendReviewText(["Sarah"], [{ name: "Oppenheimer", rating: null }])).toEqual({ lead: "Sarah", rest: " reviewed Oppenheimer" });
    const e = (name: string) => ({ name, rating: null });
    expect(friendReviewText(["Sarah", "Tom", "Ann"], [e("A"), e("B"), e("C"), e("D"), e("E")])).toEqual({ lead: "Sarah and 2 others", rest: " posted reviews: A, B, C and 2 more" });
    expect(friendReviewText(["Sarah", "Tom"], [e("A"), e("B")])).toEqual({ lead: "Sarah and Tom", rest: " posted reviews: A and B" });
    expect(friendReviewText(["Sarah"], [e("A"), e("B"), e("C")])).toEqual({ lead: "Sarah", rest: " posted 3 reviews: A, B and C" });
  });
  it("news: never private; new or newly shared yes; an edit only a day after the last save", () => {
    const at = new Date("2026-05-02T12:00:00Z");
    const before = (ms: number) => new Date(at.getTime() - ms);
    expect(isNewsWorthy(null, "private", at)).toBe(false);
    expect(isNewsWorthy({ visibility: "friends", updatedAt: before(1) }, "private", at)).toBe(false);
    expect(isNewsWorthy(null, "friends", at)).toBe(true);
    expect(isNewsWorthy({ visibility: "private", updatedAt: before(1000) }, "public", at)).toBe(true);
    expect(isNewsWorthy({ visibility: "friends", updatedAt: before(3_600_000) }, "friends", at)).toBe(false);
    expect(isNewsWorthy({ visibility: "friends", updatedAt: before(EDIT_QUIET_MS - 1) }, "public", at)).toBe(false);
    expect(isNewsWorthy({ visibility: "friends", updatedAt: before(EDIT_QUIET_MS) }, "friends", at)).toBe(true);
  });
});
