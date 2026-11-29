import { describe, expect, it } from "vitest";
import { listTitle, smartListMetadata, pageTitle, searchTitle, titleMetadata, titleWithYear } from "./page-title";

describe("page titles", () => {
  it("joins parts with the brand last, skipping empty ones", () => {
    expect(pageTitle("Library")).toBe("Library · Matinee");
    expect(pageTitle(null, " ", "Settings")).toBe("Settings · Matinee");
    expect(pageTitle()).toBe("Matinee");
  });
  it("browse lists and their Coming soon views", () => {
    expect(listTitle("home", undefined)).toBe("Movies at Home · Matinee");
    expect(listTitle("home", "soon")).toBe("Coming Soon at Home · Matinee");
    expect(listTitle("theaters", "now")).toBe("In Theaters · Matinee");
    expect(listTitle("theaters", "soon")).toBe("Coming Soon to Theaters · Matinee");
    expect(listTitle("tv", undefined)).toBe("TV · Matinee");
    expect(listTitle("tv", "soon")).toBe("Coming Soon on TV · Matinee");
  });
  it("movie / show names carry the year when known", () => {
    expect(titleWithYear("The Odyssey", "2026-07-17")).toBe("The Odyssey (2026)");
    expect(titleWithYear("Severance", null)).toBe("Severance");
  });
  it("search shows the query, trimmed and capped", () => {
    expect(searchTitle(undefined)).toBe("Search · Matinee");
    expect(searchTitle("  super   mario ")).toBe("“super mario” · Search · Matinee");
    expect(searchTitle("x".repeat(100))).toMatch(/^“x{59}…” · Search · Matinee$/);
  });
  it("smart list: the tab shows the name only when the viewer may open it; the link preview only when anyone may; never indexed", () => {
    const m = smartListMetadata("Short horror", { name: "Short horror", ownerName: "Ada", summary: "Horror · Under 1h 40" });
    expect(m.title).toBe("Short horror · Smart list · Matinee");
    expect(m.robots).toEqual({ index: false, follow: false });
    expect(m.openGraph).toMatchObject({ title: "Short horror", description: "Horror · Under 1h 40 · a smart list by Ada on Matinee" });
    const hidden = smartListMetadata(null, null);
    expect(hidden.title).toBe("Smart list · Matinee");
    expect(JSON.stringify(hidden)).not.toContain("Short horror");
    expect(hidden.openGraph).toMatchObject({ title: "A smart list on Matinee" });
  });
  it("title metadata: tab title, description, TMDB backdrop for the link preview; unknown → brand", () => {
    const m = titleMetadata({ name: "The Odyssey", date: "2026-07-17", overview: "Odysseus goes home.", backdropPath: "/b.jpg", posterPath: "/p.jpg" });
    expect(m.title).toBe("The Odyssey (2026) · Matinee");
    expect(m.description).toBe("Odysseus goes home.");
    expect(m.openGraph).toMatchObject({ title: "The Odyssey (2026)", images: [{ url: "https://image.tmdb.org/t/p/w780/b.jpg" }] });
    expect(titleMetadata(null)).toEqual({ title: "Matinee" });
    expect(titleMetadata({ name: "X", date: null, overview: "y".repeat(300), backdropPath: null, posterPath: null }).description).toHaveLength(200);
  });
});
