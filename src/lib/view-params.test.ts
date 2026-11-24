import { describe, expect, it } from "vitest";
import { applyChanges, effectiveParams } from "./defaults";
import type { Prefs } from "./prefs";
import { canonicalParams, matchesView, renameViewInput, saveViewInput, viewName, viewToUrlParams } from "./view-params";

describe("canonicalParams", () => {
  it("keeps only valid keys for the page and drops unknown ones", () => {
    const c = canonicalParams({ services: "netflix", rt: "80", bogus: "1", page: "3", do: "saveview", "__proto__": "x" }, "home");
    expect(c).toEqual({ services: "netflix", released: "all", lang: "en", rt: "80", critics: "20", audience: "500", votes: "1000" });
    expect(Object.keys(c)).not.toContain("bogus");
  });

  it("theaters has no services / types, and its own sorts", () => {
    const c = canonicalParams({ services: "netflix", types: "free", sort: "popular", genres: "28" }, "theaters");
    expect(c).toEqual({ genres: "28", lang: "en", critics: "20", audience: "500", votes: "1000", sort: "popular" });
    // `popular` is not a Home sort, `theatrical` is not a Theaters sort: both fall back to "newest" (left out)
    expect(canonicalParams({ sort: "popular" }, "home").sort).toBeUndefined();
    expect(canonicalParams({ sort: "theatrical" }, "theaters").sort).toBeUndefined();
    expect(canonicalParams({ sort: "theatrical" }, "home").sort).toBe("theatrical");
  });

  it("normalizes values: sorted unique lists, clamped numbers, bad service keys and non-strings dropped", () => {
    const c = canonicalParams({ services: "hulu,netflix,netflix,<script>,Bad Key", genres: "35,28,28,x,0,-4", types: "buy,free,nope", rt: "500", imdb: "7.26", lang: "fr,en,xx1", critics: "-5", votes: 12 }, "home");
    expect(c).toMatchObject({ services: "hulu,netflix", genres: "28,35", types: "free,buy", rt: "100", imdb: "7.3", lang: "en,fr", critics: "0", votes: "1000" });
  });

  it("language: default en, 'all' = any, junk falls back to en", () => {
    expect(canonicalParams({}, "home").lang).toBe("en");
    expect(canonicalParams({ lang: "all" }, "home").lang).toBe("all");
    expect(canonicalParams({ lang: "" }, "home").lang).toBe("all");
    expect(canonicalParams({ lang: "!!!" }, "home").lang).toBe("en");
  });

  it("released: home Now only, canonical, junk falls back to any year", () => {
    expect(canonicalParams({}, "home").released).toBe("all");
    expect(canonicalParams({ released: "2000-" }, "home").released).toBe("2000-");
    expect(canonicalParams({ released: "2010-2000" }, "home").released).toBe("2000-2010"); // swapped
    expect(canonicalParams({ released: "2015-2015" }, "home").released).toBe("2015");
    expect(canonicalParams({ released: "1950-" }, "home").released).toBe("2000-"); // clamped to the catalog
    expect(canonicalParams({ released: "abc" }, "home").released).toBe("all");
    expect(canonicalParams({ released: "this-year" }, "home").released).toBe("this-year");
    expect(canonicalParams({ released: "2000-", when: "soon" }, "home")).not.toHaveProperty("released"); // Coming soon has no Released filter
    expect(canonicalParams({ released: "2000-" }, "theaters")).not.toHaveProperty("released");
  });

  it("is idempotent", () => {
    const once = canonicalParams({ services: "netflix", rt: "80", sort: "tomatometer", genres: "35,28" }, "home");
    expect(canonicalParams(once, "home")).toEqual(once);
  });
});

describe("matchesView", () => {
  const view = canonicalParams({ services: "netflix", rt: "80" }, "home");
  it("matches the same effective filters however they are spelled", () => {
    expect(matchesView({ services: "netflix", rt: "80" }, view, "home")).toBe(true);
    expect(matchesView({ rt: "80.0", services: "netflix,netflix", lang: "en", critics: "20" }, view, "home")).toBe(true);
    expect(matchesView({ services: "netflix", rt: "80", extra: "1" }, view, "home")).toBe(true);
  });
  it("does not match when anything differs", () => {
    expect(matchesView({ services: "netflix", rt: "75" }, view, "home")).toBe(false);
    expect(matchesView({ services: "netflix,hulu", rt: "80" }, view, "home")).toBe(false);
    expect(matchesView({ services: "netflix", rt: "80", sort: "imdb" }, view, "home")).toBe(false);
    expect(matchesView({ services: "netflix", rt: "80", lang: "all" }, view, "home")).toBe(false);
    expect(matchesView({ services: "netflix" }, view, "home")).toBe(false);
  });
  it("on Theaters, services in the effective params (from my defaults) don't matter", () => {
    const v = canonicalParams({ rt: "70" }, "theaters");
    expect(matchesView({ rt: "70", services: "netflix" }, v, "theaters")).toBe(true);
  });
});

describe("viewToUrlParams: a view on top of my defaults", () => {
  const mine: Prefs = { services: "netflix,hulu", lang: "en", critics: "50" };
  const eff = (url: Record<string, string>) => effectiveParams(mine, url);

  it("gives exactly the view's filters, and never writes a default into the URL", () => {
    const view = canonicalParams({ services: "netflix", rt: "80", critics: "20" }, "home");
    const url = viewToUrlParams(view, mine, "home");
    expect(url).toEqual({ services: "netflix", rt: "80", critics: "20" });
    expect(matchesView(eff(url), view, "home")).toBe(true);
    // lang=en equals my default, so it isn't in the URL
    expect(url).not.toHaveProperty("lang");
  });

  it("values equal to my defaults stay out of the URL (services and minimums)", () => {
    const view = canonicalParams({ services: "hulu,netflix", critics: "50", genres: "28" }, "home");
    const url = viewToUrlParams(view, mine, "home");
    expect(url).toEqual({ genres: "28" });
    expect(matchesView(eff(url), view, "home")).toBe(true);
  });

  it("keys the view doesn't set go back to off / defaults, whatever was in the URL before", () => {
    // A view with no services, while my defaults have services: the URL must say "no services" explicitly.
    const view = canonicalParams({ rt: "60", critics: "50" }, "home");
    const url = viewToUrlParams(view, mine, "home");
    expect(url).toEqual({ services: "", rt: "60" });
    expect(matchesView(eff(url), view, "home")).toBe(true);
    // And applying it never keeps the previous page's explicit filters.
    expect(url).not.toHaveProperty("genres");
  });

  it("a view that sets a language / sort different from my defaults writes only those", () => {
    const view = canonicalParams({ lang: "all", sort: "tomatometer", services: "hulu,netflix", critics: "50" }, "home");
    expect(viewToUrlParams(view, mine, "home")).toEqual({ lang: "all", sort: "tomatometer" });
  });

  it("with no defaults at all, only what differs from the built-ins is written", () => {
    const view = canonicalParams({ services: "netflix", rt: "80" }, "home");
    expect(viewToUrlParams(view, {}, "home")).toEqual({ services: "netflix", rt: "80" });
    expect(viewToUrlParams(canonicalParams({}, "home"), {}, "home")).toEqual({});
  });

  it("theaters: only theater keys, never services even when my defaults have them", () => {
    const view = canonicalParams({ rt: "70", sort: "popular" }, "theaters");
    const url = viewToUrlParams(view, mine, "theaters");
    // (critics 20 is what the view saved; my default is 50)
    expect(url).toEqual({ rt: "70", sort: "popular", critics: "20" });
    expect(url).not.toHaveProperty("services");
    expect(matchesView(eff(url), view, "theaters")).toBe(true);
  });

  it("round trip: applying a view then changing a filter by hand still works with applyChanges", () => {
    const view = canonicalParams({ services: "netflix", rt: "80", critics: "50" }, "home");
    const url = viewToUrlParams(view, mine, "home");
    expect(applyChanges(url, mine, { rt: null })).toEqual({ services: "netflix" });
  });
});

describe("input schemas", () => {
  it("names: cleaned with cleanLine, 1–40 characters", () => {
    expect(viewName.parse("  Netflix\t 80%+  \n")).toBe("Netflix 80%+");
    expect(viewName.parse("evil\u202Efdp.exe\u0000")).toBe("evilfdp.exe");
    expect(viewName.parse("é".normalize("NFD"))).toBe("é".normalize("NFC"));
    expect(viewName.parse("x".repeat(40))).toHaveLength(40);
    expect(viewName.safeParse("x".repeat(41)).success).toBe(false);
    expect(viewName.safeParse("   \u200B ").success).toBe(false);
    expect(viewName.safeParse("").success).toBe(false);
    expect(viewName.safeParse(5).success).toBe(false);
  });
  it("scope must be home or theaters; params must be a string map; ids must be uuids", () => {
    const ok = { scope: "home", name: "A", params: { rt: "80" } };
    expect(saveViewInput.safeParse(ok).success).toBe(true);
    expect(saveViewInput.safeParse({ ...ok, scope: "movies" }).success).toBe(false);
    expect(saveViewInput.safeParse({ ...ok, params: { rt: 80 } }).success).toBe(false);
    expect(saveViewInput.safeParse({ ...ok, params: "rt=80" }).success).toBe(false);
    expect(renameViewInput.safeParse({ id: "1; drop table saved_views", name: "A" }).success).toBe(false);
  });
});
