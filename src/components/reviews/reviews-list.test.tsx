import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ReviewRowData } from "@/lib/review-rows";
import { ActivityList } from "../social/activity-list";
import { KindFilter } from "./kind-filter";
import { ReviewsList } from "./reviews-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/account-actions", () => ({ reviewTitle: async () => ({ ok: true }) }));
vi.mock("@/app/tv-actions", () => ({ reviewEpisodeAction: async () => ({ ok: true }), reviewSeasonAction: async () => ({ ok: true }), loadReviewsAction: async () => ({ ok: true, cards: [] }) }));
vi.mock("@/app/review-actions", () => ({ loadReviewsPageAction: async () => ({ ok: true, items: [], hasMore: false }) }));

const row = (over: Partial<ReviewRowData>): ReviewRowData => ({ kind: "movie", tmdbId: 1, season: null, episode: null, title: "Oppenheimer", label: null, posterPath: "/p.jpg", stillPath: null, rating: 18, review: "Great", visibility: "friends", at: new Date().toISOString(), href: "/movie/1", ...over });

describe("review lists", () => {
  it("a row shows title, label, stars, text and when; Edit / Delete only on my own list; text is escaped", () => {
    const items = [
      row({ kind: "episode", tmdbId: 2, season: 3, episode: 7, title: "<b>The Bear</b>", label: "S3 E7 · Forks", stillPath: "/s.jpg", review: "<script>alert(1)</script>\nSecond line", href: "/tv/2?season=3#seasons" }),
      row({ kind: "season", tmdbId: 2, season: 2, title: "The Bear", label: "Season 2", href: "/tv/2?season=2#seasons", rating: null, visibility: "private" }),
      row({}),
    ];
    const mine = renderToStaticMarkup(createElement(ReviewsList, { initial: items, hasMore: true, kind: "all", editable: true, empty: null }));
    expect(mine).toContain("S3 E7 · Forks");
    expect(mine).toContain("4.5★");
    expect(mine).toContain('href="/tv/2?season=3#seasons"');
    expect(mine).toContain("w185/s.jpg"); // an episode shows its still
    expect(mine).toContain("w185/p.jpg");
    expect(mine).toContain("Edit");
    expect(mine).toContain("Delete");
    expect(mine).toContain("Only you"); // visibility badge
    expect(mine).toContain("Show more");
    expect(mine).not.toContain("<script>");
    expect(mine).toContain("&lt;script&gt;");
    const theirs = renderToStaticMarkup(createElement(ReviewsList, { initial: items, hasMore: false, kind: "all", handle: "sarah", editable: false, empty: null }));
    expect(theirs).not.toContain("Edit");
    expect(theirs).not.toContain("Delete");
    expect(theirs).not.toContain("Only you");
    expect(theirs).not.toContain("Show more");
  });

  it("long reviews get Read more; an empty list shows the empty state", () => {
    const long = renderToStaticMarkup(createElement(ReviewsList, { initial: [row({ review: "word ".repeat(80) })], hasMore: false, kind: "movie", editable: false, empty: null }));
    expect(long).toContain("Read more");
    expect(renderToStaticMarkup(createElement(ReviewsList, { initial: [], hasMore: false, kind: "movie", editable: true, empty: createElement("p", null, "Nothing here") }))).toContain("Nothing here");
  });

  it("the filter: All · Movies · TV · Seasons · Episodes with counts, the current one marked", () => {
    const html = renderToStaticMarkup(createElement(KindFilter, { current: "season", counts: { all: 9, movie: 2, tv: 3, season: 1, episode: 3 }, href: (k) => `/library?rk=${k}#reviews` }));
    for (const label of ["All", "Movies", "TV", "Seasons", "Episodes"]) expect(html).toContain(label);
    expect(html).toContain('href="/library?rk=episode#reviews"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("the activity feed names a season / episode entry and links to the season", () => {
    const html = renderToStaticMarkup(
      createElement(ActivityList, {
        items: [{ who: { handle: "sarah", name: "Sarah", image: null }, kind: "review", scope: "episode", tmdbId: 2, mediaType: "tv", title: "The Bear", label: "S3 E7", href: "/tv/2?season=3#seasons", posterPath: null, status: null, rating: 18, review: "Loved it", at: new Date() }],
      }),
    );
    expect(html).toContain("reviewed");
    expect(html).toContain("S3 E7");
    expect(html).toContain('href="/tv/2?season=3#seasons"');
    expect(html).toContain("Loved it");
  });
});
