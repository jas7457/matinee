import { describe, expect, it } from "vitest";
import { cardUsesFallback, fallbackFootnote, fallbackSuffix } from "./date-fallback";

describe("cardUsesFallback", () => {
  it("a borrowed home date is marked on At Home cards; a Coming soon card by its own flag; Theaters never", () => {
    expect(cardUsesFallback({ homeFallback: true, homeLabel: "Dec 5" })).toBe(true);
    expect(cardUsesFallback({ homeFallback: false, homeLabel: "Dec 5" })).toBe(false);
    expect(cardUsesFallback({ homeFallback: true }, "theaters")).toBe(false);
    expect(cardUsesFallback({ soon: { kind: "home", fallback: true } })).toBe(true);
    expect(cardUsesFallback({ soon: { kind: "theaters", fallback: true } })).toBe(false);
    expect(cardUsesFallback({ homeFallback: true, soon: { kind: "home", fallback: false } })).toBe(false);
  });

  it("an old movie's chip is its release year: not marked when that year comes from this country's own theatrical date, marked when it comes from the borrowed home date", () => {
    expect(cardUsesFallback({ homeFallback: true, homeLabel: "2010", usTheatricalDate: "2010-05-04" })).toBe(false);
    expect(cardUsesFallback({ homeFallback: true, homeLabel: "2010", usTheatricalDate: null })).toBe(true);
    expect(cardUsesFallback({ homeFallback: true, homeLabel: "2011", usTheatricalDate: "2010-05-04" })).toBe(true); // not that year: the label came from elsewhere
  });
});

describe("wording", () => {
  it("names the reference country's date, and only non-reference viewers get a footnote", () => {
    expect(fallbackSuffix()).toBe(" (US date)");
    expect(fallbackFootnote("US")).toBeNull();
    expect(fallbackFootnote("CA")).toBe("* US date: no Canadian date announced yet");
  });
});
