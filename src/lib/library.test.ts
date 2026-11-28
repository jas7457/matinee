import { describe, expect, it } from "vitest";
import { LIBRARY_MEDIA, mergeShelf, parseLibraryParams, shelfHref, shelvesOf, sortShelf } from "./library";

describe("Library params (the All · Movies · TV switch and the shelf)", () => {
  it("defaults to All, Want to watch", () => {
    expect(parseLibraryParams({})).toMatchObject({ media: "all", shelf: "want_to_watch", allShelf: false });
  });
  it("old URLs keep working: ?type=tv and ?shelf=…", () => {
    expect(parseLibraryParams({ type: "tv" })).toMatchObject({ media: "tv", shelf: "want_to_watch" });
    expect(parseLibraryParams({ type: "tv", shelf: "stopped" })).toMatchObject({ media: "tv", shelf: "stopped" });
    expect(parseLibraryParams({ shelf: "watched" })).toMatchObject({ media: "all", shelf: "watched" });
    expect(parseLibraryParams({ shelf: ["watching", "x"] })).toMatchObject({ shelf: "watching" });
  });
  it("Movies is ?type=movies (and movie); junk falls back to All", () => {
    expect(parseLibraryParams({ type: "movies" }).media).toBe("movie");
    expect(parseLibraryParams({ type: "movie" }).media).toBe("movie");
    expect(parseLibraryParams({ type: "anime" }).media).toBe("all");
  });
  it("Stopped exists for All and TV, not for Movies", () => {
    expect(shelvesOf("all")).toContain("stopped");
    expect(shelvesOf("tv")).toContain("stopped");
    expect(shelvesOf("movie")).not.toContain("stopped");
    expect(parseLibraryParams({ type: "movies", shelf: "stopped" }).shelf).toBe("want_to_watch");
    expect(parseLibraryParams({ shelf: "stopped" }).shelf).toBe("stopped");
  });
  it("see-all flags", () => {
    expect(parseLibraryParams({ all: "1", lists: "all", ratings: "all", rk: "episode" })).toMatchObject({ allShelf: true, allLists: true, allRatings: true, reviewKind: "episode" });
    expect(parseLibraryParams({ rk: "nope" }).reviewKind).toBe("all");
    expect(parseLibraryParams({}).reviewKind).toBe("all");
    expect(parseLibraryParams({ all: "yes" }).allShelf).toBe(false);
  });
  it("the switch offers All · Movies · TV", () => {
    expect(LIBRARY_MEDIA.map((m) => m.label)).toEqual(["All", "Movies", "TV"]);
  });
});

describe("shelfHref", () => {
  it("leaves defaults out and lands on the Shelves section", () => {
    expect(shelfHref("all", "want_to_watch")).toBe("/library#shelves");
    expect(shelfHref("tv", "want_to_watch")).toBe("/library?type=tv#shelves");
    expect(shelfHref("movie", "watched")).toBe("/library?type=movies&shelf=watched#shelves");
    expect(shelfHref("all", "stopped", { all: true })).toBe("/library?shelf=stopped&all=1#shelves");
  });
  it("round-trips through parseLibraryParams", () => {
    for (const media of ["all", "movie", "tv"] as const) {
      for (const shelf of shelvesOf(media)) {
        const q = Object.fromEntries(new URLSearchParams(shelfHref(media, shelf).replace(/^\/library\??/, "").replace(/#.*/, "")));
        expect(parseLibraryParams(q)).toMatchObject({ media, shelf });
      }
    }
  });
});

describe("mergeShelf", () => {
  it("mixes movies and shows, most recently moved first", () => {
    const d = (n: number) => ({ statusChangedAt: new Date(2026, 0, n) });
    const out = mergeShelf([{ ...d(3), k: "m3" }, { ...d(1), k: "m1" }], [{ ...d(2), k: "s2" }, { ...d(4), k: "s4" }]);
    expect(out.map((x) => x.k)).toEqual(["s4", "m3", "s2", "m1"]);
  });
});

describe("shelf sort", () => {
  const d = (s: string) => new Date(s);
  const rows = [
    { id: "a", statusChangedAt: d("2026-11-20"), addedAt: d("2026-01-01"), streamDate: "2026-03-01" },
    { id: "b", statusChangedAt: d("2026-11-25"), addedAt: d("2026-06-01"), streamDate: null },
    { id: "c", statusChangedAt: d("2026-11-10"), addedAt: d("2026-09-01"), streamDate: "2026-12-05" },
    { id: "d", statusChangedAt: d("2026-11-01"), addedAt: d("2026-02-01"), streamDate: "2025-07-04" },
  ];
  it("parses ?sort= (default recent) and keeps it in shelf links", () => {
    expect(parseLibraryParams({}).sort).toBe("recent");
    expect(parseLibraryParams({ sort: "added" }).sort).toBe("added");
    expect(parseLibraryParams({ sort: "streaming" }).sort).toBe("streaming");
    expect(parseLibraryParams({ sort: "bogus" }).sort).toBe("recent");
    expect(shelfHref("all", "watched", { sort: "added" })).toBe("/library?shelf=watched&sort=added#shelves");
    expect(shelfHref("all", "want_to_watch", { sort: "recent" })).toBe("/library#shelves");
  });
  it("recent: most recently moved; added: newest addition first", () => {
    expect(sortShelf(rows, "recent").map((r) => r.id)).toEqual(["b", "a", "c", "d"]);
    expect(sortShelf(rows, "added").map((r) => r.id)).toEqual(["c", "b", "d", "a"]);
  });
  it("streaming: latest date first (announced dates on top), unknown dates last", () => {
    expect(sortShelf(rows, "streaming").map((r) => r.id)).toEqual(["c", "a", "d", "b"]);
  });
});
