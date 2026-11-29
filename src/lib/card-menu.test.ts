import { describe, expect, it, vi } from "vitest";
import { focusAfterRemoval, ignoreCardPress, openCardMenuAt, registerCard } from "./card-menu";

/** A tiny DOM: elements with `closest` / `matches` that follow a parent chain. */
class El {
  parent: El | null = null;
  constructor(private tag: string, private attrs: Record<string, string> = {}) {}
  child(e: El) {
    e.parent = this;
    return e;
  }
  closestOf(sel: string): El | null {
    const parts = sel.split(",").map((x) => x.trim());
    const up = (n: El | null): El | null => (!n ? null : parts.some((p) => n.is(p)) ? n : up(n.parent));
    return up(this);
  }
  is(sel: string): boolean {
    if (sel === "a" || sel === "button") return this.tag === sel;
    const attr = sel.match(/^\[([a-z-]+)\]$/);
    if (attr) return attr[1] in this.attrs;
    if (sel === "a[data-preview]") return this.tag === "a" && "data-preview" in this.attrs;
    if (sel === "h3 a") return this.tag === "a" && this.parent?.tag === "h3";
    return false;
  }
}
// card-menu.ts tests `target instanceof Element`: give it ours.
vi.stubGlobal("Element", El);
(El.prototype as unknown as { closest: (s: string) => El | null; matches: (s: string) => boolean }).closest = function (this: El, s: string) {
  return this.closestOf(s);
};
(El.prototype as unknown as { matches: (s: string) => boolean }).matches = function (this: El, s: string) {
  return s.split(",").some((p) => this.is(p.trim()));
};

const card = () => {
  const article = new El("article", { "data-card": "" });
  const h3 = article.child(new El("h3"));
  return { article, title: h3.child(new El("a")), logo: article.child(new El("a")), btn: article.child(new El("button")) };
};

describe("the delegated long-press: finding the card under the finger", () => {
  it("a registered card opens its own menu; the title link starts it, logo links and buttons don't", () => {
    const c = card();
    const open = vi.fn();
    registerCard(c.article as unknown as Element, open);
    expect(ignoreCardPress(c.title as unknown as Element)).toBe(false);
    expect(ignoreCardPress(c.article as unknown as Element)).toBe(false);
    expect(ignoreCardPress(c.logo as unknown as Element)).toBe(true);
    expect(ignoreCardPress(c.btn as unknown as Element)).toBe(true);
    expect(openCardMenuAt(c.title as unknown as Element)).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("outside any card, or on a card that isn't registered (no account features), nothing starts", () => {
    const c = card();
    expect(ignoreCardPress(c.title as unknown as Element)).toBe(true);
    expect(openCardMenuAt(c.title as unknown as Element)).toBe(false);
    expect(ignoreCardPress(new El("div") as unknown as Element)).toBe(true);
    expect(ignoreCardPress(null)).toBe(true);
    expect(openCardMenuAt(null)).toBe(false);
  });

  it("unregistering (the card unmounted) stops it", () => {
    const c = card();
    const off = registerCard(c.article as unknown as Element, () => {});
    off();
    expect(openCardMenuAt(c.title as unknown as Element)).toBe(false);
  });
});

describe("focus when a card leaves its grid", () => {
  it("goes to the next card, the previous one at the end, nowhere when it was the only one", () => {
    expect(focusAfterRemoval(0, 5)).toBe(1);
    expect(focusAfterRemoval(2, 5)).toBe(3);
    expect(focusAfterRemoval(4, 5)).toBe(3);
    expect(focusAfterRemoval(0, 1)).toBeNull();
    expect(focusAfterRemoval(-1, 0)).toBeNull();
  });
});
