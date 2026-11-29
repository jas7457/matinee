import { describe, expect, it } from "vitest";
import { countAfterMarks, dropMarked, nextOffset } from "./not-interested-view";

describe("discovery grids drop titles marked Not interested", () => {
  it("dropMarked keeps the order of what is left; Undo (no longer marked) brings the title back in its place", () => {
    const items = [1, 2, 3, 4];
    expect(dropMarked(items, (n) => n === 2)).toEqual([1, 3, 4]);
    expect(dropMarked(items, () => false)).toEqual([1, 2, 3, 4]);
    expect(dropMarked(items, () => true)).toEqual([]);
  });

  it("Load more starts earlier by the loaded titles that are marked now (the server no longer counts them)", () => {
    // 60 loaded, 2 marked since: the server's list lost them, so the next page starts at 58, not 60 (which would skip 2 unseen titles).
    expect(nextOffset(60, 2)).toBe(58);
    expect(nextOffset(60, 0)).toBe(60);
    expect(nextOffset(2, 5)).toBe(0);
  });

  it("the count follows the marks, and never drops below what is on screen", () => {
    expect(countAfterMarks(180, 2, 58)).toBe(178);
    expect(countAfterMarks(180, 0, 60)).toBe(180);
    expect(countAfterMarks(10, 4, 10)).toBe(10);
  });
});
