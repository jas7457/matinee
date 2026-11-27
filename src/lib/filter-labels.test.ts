import { describe, expect, it } from "vitest";
import { applyChanges, effectiveParams } from "./defaults";
import { pickedLabel, scoresPillLabel, servicesPill, usesCompactServices } from "./filter-labels";

const SERVICES = [
  { key: "netflix", name: "Netflix", logoPath: "/n.jpg" },
  { key: "prime", name: "Prime Video", logoPath: "/p.jpg" },
  { key: "hulu", name: "Hulu", logoPath: "/h.jpg" },
  { key: "max", name: "Max", logoPath: null },
  { key: "disney", name: "Disney+", logoPath: null },
];

describe("pill labels", () => {
  it("genres: none / one / one plus the rest", () => {
    expect(pickedLabel([], "All genres")).toBe("All genres");
    expect(pickedLabel(["Comedy"], "All genres")).toBe("Comedy");
    expect(pickedLabel(["Comedy", "Horror", "Drama"], "All genres")).toBe("Comedy +2");
  });
  it("scores: plain text, no glyphs", () => {
    expect(scoresPillLabel({}, false)).toBe("Any score");
    expect(scoresPillLabel({ rt: "90" }, false)).toBe("Tomatometer 90+");
    expect(scoresPillLabel({ imdb: "7.5" }, false)).toBe("IMDb 7.5+");
    expect(scoresPillLabel({ rt: "90", pop: "80" }, false)).toBe("2 minimums");
    expect(scoresPillLabel({ rt: "0" }, false)).toBe("Any score");
    expect(scoresPillLabel({}, true)).toBe("Custom minimums");
    expect(scoresPillLabel({ pop: "80" }, true)).toBe("2 minimums");
  });
});

describe("Services pill", () => {
  it("All services when nothing is selected", () => {
    expect(servicesPill([], SERVICES)).toEqual({ all: true, logos: [], more: 0, text: "All services" });
  });
  it("up to three logos, in the order of the selection", () => {
    const p = servicesPill(["prime", "netflix"], SERVICES);
    expect(p.all).toBe(false);
    expect(p.logos.map((s) => s.key)).toEqual(["prime", "netflix"]);
    expect(p.more).toBe(0);
    expect(p.text).toBe("Prime Video, Netflix");
    expect(servicesPill(["netflix", "prime", "hulu"], SERVICES)).toMatchObject({ more: 0, text: "Netflix, Prime Video, Hulu" });
  });
  it("three logos and +N for the rest", () => {
    const p = servicesPill(["netflix", "prime", "hulu", "max", "disney"], SERVICES);
    expect(p.logos.map((s) => s.key)).toEqual(["netflix", "prime", "hulu"]);
    expect(p.more).toBe(2);
    expect(p.text).toBe("Netflix, Prime Video, Hulu +2");
  });
  it("a service the catalog no longer knows still shows (so it can be removed)", () => {
    expect(servicesPill(["gone"], SERVICES).logos).toEqual([{ key: "gone", name: "gone", logoPath: null }]);
  });
});

describe("compact services: only for a signed-in visitor with saved services", () => {
  it("signed in with saved services: the pill replaces the tile row", () => {
    expect(usesCompactServices(true, ["netflix"])).toBe(true);
  });
  it("signed out keeps the tile row (even with a cookie default), and so does a signed-in visitor with nothing saved", () => {
    expect(usesCompactServices(false, ["netflix"])).toBe(false);
    expect(usesCompactServices(false, [])).toBe(false);
    expect(usesCompactServices(true, [])).toBe(false);
  });
  it("the page assumes the saved services without them being in the URL", () => {
    const mine = { services: "netflix,hulu" };
    expect(effectiveParams(mine, {}).services).toBe("netflix,hulu");
    // Picking another service for this view only is a URL change; going back to the saved set clears it again.
    expect(applyChanges({}, mine, { services: "netflix,hulu,max" })).toEqual({ services: "netflix,hulu,max" });
    expect(applyChanges({ services: "netflix,hulu,max" }, mine, { services: "hulu,netflix" })).toEqual({});
    // "All services" is written down (services=), because the defaults have some.
    expect(applyChanges({}, mine, { services: null })).toEqual({ services: "" });
    expect(effectiveParams(mine, { services: "" }).services).toBe("");
  });
});
