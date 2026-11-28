import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/account-actions", () => ({ rateTitle: async () => ({ ok: true }), reviewTitle: async () => ({ ok: true }), removeTitleAction: async () => ({ ok: true }), setTitleStatus: async () => ({ ok: true }) }));
vi.mock("@/app/tv-actions", () => ({ clearShowProgressAction: async () => ({ ok: true }) }));
vi.mock("./hover-preview/host", () => ({ HoverPreviewHost: () => null }));

import { MyRating, MyReview, ratingHint } from "./my-take";
import { type ClientTitle, TitlesProvider } from "./titles-provider";

const render = (node: React.ReactNode, initial: Record<number, ClientTitle> = {}, signedIn = true) => renderToStaticMarkup(<TitlesProvider initial={initial} signedIn={signedIn}>{node}</TitlesProvider>);
const text = (h: string) => h.replace(/<[^>]*>/g, "");

describe("the rating row (under the scores)", () => {
  it("unrated: label, stars, a 'Write a review' link and the hint as a tooltip + description, not as visible text", () => {
    const html = render(createElement(MyRating, { tmdbId: 7 }));
    expect(html).toContain("Your rating");
    expect(html).toContain('role="slider"');
    expect(html).toContain("Write a review");
    expect(html).toContain('data-tip-name="Rating a movie adds it to Watched"'); // the shared tooltip
    expect(html).toMatch(/aria-describedby="rating-hint-7"/);
    expect(html).toMatch(/<span id="rating-hint-7" class="sr-only">Rating a movie adds it to Watched<\/span>/);
    expect(html).not.toContain("Clear your rating");
    // Nothing else says it: strip the tooltip/description and the sentence is gone from the visible text.
    expect(text(html.replace(/<span id="rating-hint-7"[^>]*>.*?<\/span>/, ""))).not.toContain("adds it to Watched");
  });

  it("a show: the hint says show; it is the key of the show (negative id) that the row reads", () => {
    expect(ratingHint("tv")).toBe("Rating a show adds it to Watched");
    const html = render(createElement(MyRating, { tmdbId: 95396, media: "tv" }));
    expect(html).toContain('data-tip-name="Rating a show adds it to Watched"');
    const rated = render(createElement(MyRating, { tmdbId: 95396, media: "tv" }), { [-95396]: { status: "watched", rating: 16 } });
    expect(rated).toContain(">4</span>"); // 16 quarters = 4 stars
    expect(rated).not.toContain("data-tip-name");
  });

  it("rated: number and clear button; the tooltip is gone (it is already on a shelf); still 'Write a review' without one", () => {
    const html = render(createElement(MyRating, { tmdbId: 7 }), { 7: { status: "watched", rating: 18 } });
    expect(html).toContain("4.5");
    expect(html).toContain('aria-label="Clear your rating"');
    expect(html).not.toContain("data-tip-name");
    expect(html).toContain("Write a review");
  });

  it("with a review the link reads 'Edit review'", () => {
    const html = render(createElement(MyRating, { tmdbId: 7 }), { 7: { status: "watched", rating: 18, review: "Great" } });
    expect(html).toContain("Edit review");
    expect(html).not.toContain("Write a review");
  });

  it("signed out: the same row (stars + link) is there", () => {
    const html = render(createElement(MyRating, { tmdbId: 7 }), {}, false);
    expect(html).toContain('role="slider"');
    expect(html).toContain("Write a review");
  });

  it("friends' average stays on the line from 701px", () => {
    const html = render(createElement(MyRating, { tmdbId: 7, friendsAverage: { stars: 4.2, count: 3 } }));
    expect(html).toContain("Friends’ average");
    expect(html).toContain("4.2★");
  });
});

describe("the review block (the old spot is gone)", () => {
  it("renders nothing without a review (no 'Your rating', no hint, no Write a review button down the page)", () => {
    const html = render(createElement(MyReview, { tmdbId: 7 }));
    expect(html).toBe("");
  });

  it("shows the review with Edit / Delete, and no rating widget", () => {
    const html = render(createElement(MyReview, { tmdbId: 7 }), { 7: { status: "watched", rating: 18, review: "<b>Great</b>\nSecond", reviewVisibility: "friends" } });
    expect(html).toContain("Your review");
    expect(html).toContain("&lt;b&gt;Great&lt;/b&gt;"); // escaped text
    expect(html).toContain("Edit");
    expect(html).toContain("Delete");
    expect(html).not.toContain('role="slider"');
    expect(html).not.toContain("Your rating");
  });
});
