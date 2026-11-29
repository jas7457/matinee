import { describe, expect, it } from "vitest";
import { canLoadMore, loadMore, needsFetch, SECTION_SIZE, startPager, visible } from "./search-pager";

const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from + i }));
const key = (r: { id: number }) => r.id;

describe("search section paging (10 at a time)", () => {
  it("starts with 10 of the 20 TMDB sent, and the button is there", () => {
    const p = startPager(rows(1, 20), true);
    expect(SECTION_SIZE).toBe(10);
    expect(visible(p)).toHaveLength(10);
    expect(canLoadMore(p)).toBe(true);
  });

  it("shows everything and no button when a section has 10 or fewer and nothing more", () => {
    const p = startPager(rows(1, 7), false);
    expect(visible(p)).toHaveLength(7);
    expect(canLoadMore(p)).toBe(false);
  });

  it("the first click reveals rows we already hold (no server call); the second needs the next page", () => {
    let p = startPager(rows(1, 20), true);
    expect(needsFetch(p)).toBe(false);
    p = loadMore(p, null, key);
    expect(visible(p).map(key)).toEqual(rows(1, 20).map(key));
    expect(p.page).toBe(1);
    expect(canLoadMore(p)).toBe(true); // TMDB has more
    expect(needsFetch(p)).toBe(true);
    p = loadMore(p, { items: rows(21, 20), hasMore: false }, key);
    expect(p.page).toBe(2);
    expect(visible(p)).toHaveLength(30);
    expect(canLoadMore(p)).toBe(true); // 10 fetched rows still hidden
    expect(needsFetch(p)).toBe(false);
    p = loadMore(p, null, key);
    expect(visible(p)).toHaveLength(40);
    expect(canLoadMore(p)).toBe(false);
  });

  it("a section that held 20 with no more pages ends after the second click", () => {
    let p = startPager(rows(1, 20), false);
    p = loadMore(p, null, key);
    expect(visible(p)).toHaveLength(20);
    expect(canLoadMore(p)).toBe(false);
  });

  it("fetches again when fewer than 10 hidden rows are left, and still reveals 10", () => {
    let p = { ...startPager(rows(1, 15), true), shown: 10 };
    expect(needsFetch(p)).toBe(true);
    p = loadMore(p, { items: rows(16, 20), hasMore: true }, key);
    expect(visible(p)).toHaveLength(20);
    expect(p.items).toHaveLength(35);
  });

  it("drops rows we already hold (a title can move between TMDB pages)", () => {
    let p = startPager(rows(1, 10), true);
    p = loadMore(p, { items: [...rows(8, 5), ...rows(11, 5)], hasMore: false }, key);
    expect(p.items.map(key)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(p.items).toHaveLength(15);
    expect(p.more).toBe(false);
  });

  it("users page 10 at a time from the server (the offset is how many we hold)", () => {
    let p = startPager(rows(1, 10), true);
    expect(canLoadMore(p)).toBe(true);
    expect(needsFetch(p)).toBe(true);
    expect(p.items.length).toBe(10); // offset for the next request
    p = loadMore(p, { items: rows(11, 4), hasMore: false }, key);
    expect(visible(p)).toHaveLength(14);
    expect(canLoadMore(p)).toBe(false);
  });

  it("sections are independent: loading one leaves the others alone", () => {
    const a = startPager(rows(1, 20), true);
    const b = startPager(rows(1, 20), true);
    const a2 = loadMore(a, null, key);
    expect(visible(a2)).toHaveLength(20);
    expect(visible(b)).toHaveLength(10);
  });
});
