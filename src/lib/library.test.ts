import { describe, expect, it } from "vitest";
import { activityHref } from "./activity-view";
import { LIBRARY_BASE, LIBRARY_MEDIA, legacyLibraryRedirect, parseLibraryParams, ratingsHref } from "./library";

describe("parseLibraryParams (the shelves browser's params live in activity-view.ts)", () => {
  it("a bare /library is All media on Want to watch", () => {
    expect(parseLibraryParams({}).activity).toMatchObject({ media: "all", shelf: "want_to_watch", sort: "recent", n: 60 });
  });
  it("old URLs keep their meaning", () => {
    expect(parseLibraryParams({ type: "tv" }).activity).toMatchObject({ media: "tv", shelf: "want_to_watch" });
    expect(parseLibraryParams({ type: "tv", shelf: "stopped" }).activity).toMatchObject({ media: "tv", shelf: "stopped" });
    expect(parseLibraryParams({ shelf: "watched" }).activity).toMatchObject({ media: "all", shelf: "watched" });
    expect(parseLibraryParams({ shelf: ["watching", "x"] }).activity.shelf).toBe("watching");
    expect(parseLibraryParams({ type: "movies" }).activity.media).toBe("movie");
    expect(parseLibraryParams({ type: "movie" }).activity.media).toBe("movie");
    expect(parseLibraryParams({ type: "anime" }).activity.media).toBe("all");
    expect(parseLibraryParams({ sort: "added" }).activity.sort).toBe("added");
    expect(parseLibraryParams({ shelf: "want", sort: "streaming" }).activity.sort).toBe("streaming");
    // Stopped is for shows only: movies fall back to the default shelf.
    expect(parseLibraryParams({ type: "movies", shelf: "stopped" }).activity.shelf).toBe("want_to_watch");
    expect(parseLibraryParams({ shelf: "stopped" }).activity.shelf).toBe("stopped");
  });
  it("?all=1 (the old Show all) shows everything; lists and review kind are separate", () => {
    expect(parseLibraryParams({ all: "1", lists: "all", ratings: "all", rk: "episode" })).toMatchObject({ activity: { n: 2000 }, allLists: true, reviewKind: "episode" });
    expect(parseLibraryParams({ rk: "nope" }).reviewKind).toBe("all");
    expect(parseLibraryParams({ all: "yes" }).activity.n).toBe(60);
    expect(parseLibraryParams({}).allLists).toBe(false);
  });
  it("the media switch labels", () => {
    expect(LIBRARY_MEDIA.map((m) => m.label)).toEqual(["All", "Movies", "TV"]);
  });
});

describe("Library URLs", () => {
  const p = (q = {}) => parseLibraryParams(q).activity;
  it("leave defaults out and end at #shelves", () => {
    expect(activityHref(LIBRARY_BASE, p())).toBe("/library#shelves");
    expect(activityHref(LIBRARY_BASE, p(), { media: "tv" })).toBe("/library?type=tv#shelves");
    expect(activityHref(LIBRARY_BASE, p(), { media: "movie", shelf: "watched" })).toBe("/library?type=movies&shelf=watched#shelves");
    expect(activityHref(LIBRARY_BASE, p(), { shelf: "watched", sort: "added" })).toBe("/library?shelf=watched&sort=added#shelves");
  });
  it("the Ratings jump link is Watched-or-any shelf + Rated, by date rated", () => {
    expect(ratingsHref()).toBe("/library?shelf=all&sort=rated&rating=rated#shelves");
    expect(p(Object.fromEntries(new URLSearchParams(ratingsHref().replace(/^\/library\?/, "").replace(/#.*/, ""))))).toMatchObject({ shelf: "all", rating: "rated", sort: "rated" });
  });
  it("old ?ratings=all goes to the Ratings shortcut; nothing else is redirected", () => {
    expect(legacyLibraryRedirect({ ratings: "all" })).toBe(ratingsHref());
    expect(legacyLibraryRedirect({ ratings: ["all", "x"] })).toBe(ratingsHref());
    expect(legacyLibraryRedirect({ ratings: "x" })).toBeNull();
    expect(legacyLibraryRedirect({})).toBeNull();
  });
  it("'Seen by me' is dropped on my own shelves, the old streaming sort works on every shelf", () => {
    expect(p({ seen: "unseen" }).seen).toBe("any");
    expect(p({ shelf: "watched", sort: "streaming" })).toMatchObject({ shelf: "watched", sort: "streaming" });
  });
});
