import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseActivityParams, type ActivityBase } from "@/lib/activity-view";
import { ActivityToolbar } from "./activity-toolbar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));

const base: ActivityBase = { path: "/u/sam", defaultShelf: "watched" };
const genres = [{ name: "Drama", count: 3 }];
const html = (q: Record<string, string>, over: { isSelf?: boolean; genres?: typeof genres; total?: number; size?: number } = {}) =>
  renderToStaticMarkup(createElement(ActivityToolbar, { base, params: parseActivityParams(q, "watched"), genres, total: 12, size: 31, unit: "titles", isSelf: false, lead: createElement("b", null, "MEDIA"), ...over }));

describe("ActivityToolbar (the same pills on my Library and a friend's profile)", () => {
  it("a friend's shelf: search, Rating, Genre, Released, Length, On my services, Seen by me, Sort, and the count", () => {
    const h = html({});
    for (const label of ["Search these titles", "Rating: Rating", "Genre: Genre", "Released: Released", "Length: Length", "Seen by me: Seen by me", "Sort by: Recently updated"]) expect(h).toContain(label);
    expect(h).toContain("On my services");
    expect(h).toContain("MEDIA"); // the phone's Media switch
    expect(h).toContain("<b class=\"num font-semibold text-fg-2\">12</b> of 31 titles");
    expect(h).not.toContain("Reset");
  });
  it("my own shelf has no Seen by me; Want to watch has no Rating pill; no genres, no Genre pill", () => {
    expect(html({}, { isSelf: true })).not.toContain("Seen by me");
    expect(html({ shelf: "want" })).not.toContain("Rating: ");
    expect(html({}, { genres: [] })).not.toContain("Genre: ");
  });
  it("active filters fill their pills, say what they are and offer Reset", () => {
    const h = html({ rating: "4", review: "1", genres: "Drama,Comedy", released: "2000-2010", len: "105", mine: "1", seen: "unseen", sort: "rating", q: "dune" });
    expect(h).toContain("Rating: 4★ &amp; up · Has review");
    expect(h).toContain("Genre: Drama +1");
    expect(h).toContain("Released: 2000–2010");
    expect(h).toContain("Length: Under 1h 45");
    expect(h).toContain("Seen by me: Not seen by me");
    expect(h).toContain("Sort by: Rating, high to low");
    expect(h).toContain('aria-pressed="true"');
    expect(h).toContain('value="dune"');
    expect(h).toContain("Reset");
  });
  it("a rating filter that is on stays visible on Want to watch (so it can be cleared), also from a link made on another shelf", () => {
    expect(html({ shelf: "want", rating: "4" })).toContain("Rating: 4★ &amp; up");
    expect(html({ shelf: "want", review: "1" })).toContain("Rating: Has review");
    expect(html({ shelf: "watching" })).toContain("Rating: Rating");
  });
  it("the phone's sort pill carries a coral dot when the sort is not the default, and no chevron on a phone", () => {
    const dot = "bg-accent ring-2 ring-bg min-[701px]:hidden";
    expect(html({})).not.toContain(dot);
    expect(html({ sort: "title" })).toContain(dot);
    expect(html({ shelf: "want" })).not.toContain(dot);
    expect(html({ shelf: "want", sort: "added" })).toContain(dot);
    expect(html({}).match(/max-\[700px\]:hidden/g)!.length).toBeGreaterThan(0);
  });
  it("a one-title count is singular, and with no filters the count is just the number", () => {
    expect(html({}, { total: 1, size: 1 })).toContain("1</b> title<");
  });
});
