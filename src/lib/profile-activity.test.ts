import { describe, expect, it } from "vitest";
import { PROFILE_SHELF, profileActivityParams, profileBase, profileRatingsHref, profileShelfHref, profileTab } from "./profile-activity";

const ALL = ["shelves", "reviews", "friends", "lists"] as const;

describe("profileActivityParams: old ?tab= links keep working", () => {
  it("a bare profile is All media on Watched", () => {
    expect(profileActivityParams({})).toMatchObject({ media: "all", shelf: PROFILE_SHELF, sort: "recent" });
  });
  it("?tab=watching|want|watched|stopped is Shelves on that shelf; an explicit shelf wins", () => {
    expect(profileActivityParams({ tab: "watching" }).shelf).toBe("watching");
    expect(profileActivityParams({ tab: "want" }).shelf).toBe("want_to_watch");
    expect(profileActivityParams({ tab: "stopped" }).shelf).toBe("stopped");
    expect(profileActivityParams({ tab: "watched", type: "tv" })).toMatchObject({ shelf: "watched", media: "tv" });
    expect(profileActivityParams({ tab: "want", shelf: "stopped" }).shelf).toBe("stopped");
  });
  it("?tab=ratings is the Ratings shortcut (every rated title, by date rated), filters of the URL still compose", () => {
    expect(profileActivityParams({ tab: "ratings" })).toMatchObject({ shelf: "all", rating: "rated", sort: "rated" });
    expect(profileActivityParams({ tab: "ratings", genres: "Drama" })).toMatchObject({ shelf: "all", rating: "rated", genres: ["Drama"] });
  });
  it("other tabs and junk leave the defaults; prototype names are not legacy tabs", () => {
    for (const tab of ["reviews", "friends", "x", "constructor", "__proto__", "toString", "hasOwnProperty"]) expect(profileActivityParams({ tab }).shelf).toBe("watched");
    expect(profileActivityParams({ tab: ["watching", "x"] }).shelf).toBe("watching");
  });
  it("on my own profile 'seen' is dropped; on somebody's it stays", () => {
    expect(profileActivityParams({ seen: "unseen" }, true).seen).toBe("any");
    expect(profileActivityParams({ seen: "unseen" }, false).seen).toBe("unseen");
  });
});

describe("profileTab", () => {
  it("old shelf tabs open Shelves; a tab the viewer can't see falls back", () => {
    for (const tab of ["watching", "want", "watched", "stopped", "ratings"]) expect(profileTab({ tab }, ALL, true)).toBe("shelves");
    expect(profileTab({ tab: "friends" }, ALL, true)).toBe("friends");
    expect(profileTab({ tab: "friends" }, ["shelves", "reviews", "lists"], true)).toBe("shelves");
    // shelves hidden: the page opens on Reviews (also for an old shelf link)
    expect(profileTab({}, ["reviews", "lists"], false)).toBe("reviews");
    expect(profileTab({ tab: "watched" }, ["reviews", "lists"], false)).toBe("reviews");
    expect(profileTab({ tab: "constructor" }, ALL, true)).toBe("shelves");
  });
});

describe("the header links are built from the defaults, whatever filters are on now", () => {
  it("N ratings = the Ratings shortcut without the current genre / search / media", () => {
    expect(profileRatingsHref("sam")).toBe("/u/sam?shelf=all&sort=rated&rating=rated");
  });
  it("N watched / N want to watch = that shelf, nothing else", () => {
    expect(profileShelfHref("sam", "watched")).toBe("/u/sam");
    expect(profileShelfHref("sam", "want_to_watch")).toBe("/u/sam?shelf=want");
  });
  it("the base of a profile", () => {
    expect(profileBase("sam")).toEqual({ path: "/u/sam", defaultShelf: "watched" });
  });
});
