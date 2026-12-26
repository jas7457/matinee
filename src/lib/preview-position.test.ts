import { describe, expect, it } from "vitest";
import { placePreview, PREVIEW_WIDTH } from "./preview-position";

const panel = { width: PREVIEW_WIDTH, height: 560 };
const vp = { width: 1440, height: 900 };
const card = (left: number, top: number, w = 200, h = 300) => ({ left, top, right: left + w, bottom: top + h });

describe("placePreview", () => {
  it("goes to the right of the card, level with its top", () => {
    expect(placePreview({ anchor: card(100, 200), panel, viewport: vp })).toEqual({ left: 312, top: 200, side: "right" });
  });
  it("flips to the left near the right edge", () => {
    const p = placePreview({ anchor: card(1180, 200), panel, viewport: vp });
    expect(p.side).toBe("left");
    expect(p.left).toBe(1180 - 12 - PREVIEW_WIDTH);
    expect(p.left + PREVIEW_WIDTH).toBeLessThanOrEqual(1180); // never covers the card
  });
  it("flips at 1024px for the rightmost column", () => {
    const p = placePreview({ anchor: card(800, 150, 190), panel, viewport: { width: 1024, height: 768 } });
    expect(p.side).toBe("left");
    expect(p.left).toBe(800 - 12 - PREVIEW_WIDTH);
  });
  it("is clamped to the viewport vertically (bottom row and a tall panel)", () => {
    expect(placePreview({ anchor: card(100, 700), panel, viewport: vp }).top).toBe(900 - 12 - 560);
    expect(placePreview({ anchor: card(100, -50), panel, viewport: vp }).top).toBe(12);
    // Below a pinned header (minTop): a card scrolled half under it doesn't pull the panel over the header row.
    expect(placePreview({ anchor: card(100, -50), panel, viewport: vp, minTop: 84 }).top).toBe(84);
    expect(placePreview({ anchor: card(100, 300), panel, viewport: vp, minTop: 84 }).top).toBe(300);
    expect(placePreview({ anchor: card(100, 300), panel: { width: 340, height: 2000 }, viewport: vp }).top).toBe(12);
  });
  it("picks the roomier side when neither fits, and stays on screen", () => {
    const narrow = { width: 500, height: 800 };
    const p = placePreview({ anchor: card(200, 100, 100), panel, viewport: narrow });
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.left + PREVIEW_WIDTH).toBeLessThanOrEqual(500 - 12);
  });
  it("a card in the middle prefers the right", () => {
    expect(placePreview({ anchor: card(520, 100), panel, viewport: vp }).side).toBe("right");
  });
});
