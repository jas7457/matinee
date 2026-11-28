import { describe, expect, it } from "vitest";
import { listTitle, pageTitle, searchTitle, titleMetadata, titleWithYear } from "./page-title";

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
  it("title metadata: tab title, description, TMDB backdrop for the link preview; unknown → brand", () => {
    const m = titleMetadata({ name: "The Odyssey", date: "2026-07-17", overview: "Odysseus goes home.", backdropPath: "/b.jpg", posterPath: "/p.jpg" });
    expect(m.title).toBe("The Odyssey (2026) · Matinee");
    expect(m.description).toBe("Odysseus goes home.");
    expect(m.openGraph).toMatchObject({ title: "The Odyssey (2026)", images: [{ url: "https://image.tmdb.org/t/p/w780/b.jpg" }] });
    expect(titleMetadata(null)).toEqual({ title: "Matinee" });
    expect(titleMetadata({ name: "X", date: null, overview: "y".repeat(300), backdropPath: null, posterPath: null }).description).toHaveLength(200);
  });
});
