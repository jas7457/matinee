import { describe, expect, it } from "vitest";
import { applyChanges, effectiveParams } from "./defaults";
import type { Prefs } from "./prefs";
import { canonicalParams, makeListInput, matchesView, pinViewInput, readSmartListUrl, renameViewInput, resolveViewParams, saveViewInput, seenViewInput, smartListQuery, viewCountsInput, viewName, viewToUrlParams } from "./view-params";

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
  it("scope must be home, theaters or tv; params must be a string map; ids must be uuids", () => {
    const ok = { scope: "home", name: "A", params: { rt: "80" } };
    expect(saveViewInput.safeParse(ok).success).toBe(true);
    expect(saveViewInput.safeParse({ ...ok, scope: "tv" }).success).toBe(true);
    expect(saveViewInput.safeParse({ ...ok, scope: "movies" }).success).toBe(false);
    expect(saveViewInput.safeParse({ ...ok, params: { rt: 80 } }).success).toBe(false);
    expect(saveViewInput.safeParse({ ...ok, params: "rt=80" }).success).toBe(false);
    expect(renameViewInput.safeParse({ id: "1; drop table saved_views", name: "A" }).success).toBe(false);
  });
});

describe("TV smart lists", () => {
  it("TV keys: services, types, first-air year, status, length; its own sorts", () => {
    const c = canonicalParams({ services: "netflix", types: "free", released: "2020-", status: "returning", len: "45", genres: "18", sort: "tomatometer", bogus: "1" }, "tv");
    expect(c).toEqual({ services: "netflix", types: "free", released: "2020-", status: "returning", len: "45", genres: "18", lang: "en", critics: "20", audience: "500", votes: "1000", sort: "tomatometer" });
    // Both statuses = any status; a junk status is dropped; `theatrical` is a movie sort
    expect(canonicalParams({ status: "returning,ended" }, "tv").status).toBeUndefined();
    expect(canonicalParams({ status: "nope" }, "tv").status).toBeUndefined();
    expect(canonicalParams({ sort: "theatrical" }, "tv").sort).toBeUndefined();
  });
  it("Coming soon on TV has no Released and no How you watch; status is TV only", () => {
    const c = canonicalParams({ when: "soon", released: "2020-", types: "free", status: "returning" }, "tv");
    expect(c.when).toBe("soon");
    expect(c.released).toBeUndefined();
    expect(c.types).toBeUndefined();
    expect(canonicalParams({ status: "returning" }, "home").status).toBeUndefined();
    expect(canonicalParams({ status: "returning" }, "theaters").status).toBeUndefined();
  });
  it("is idempotent for TV", () => {
    const once = canonicalParams({ services: "hulu,netflix", status: "ended", released: "2015-2020", len: "30" }, "tv");
    expect(canonicalParams(once, "tv")).toEqual(once);
  });
});

describe("services follow my settings (services=mine)", () => {
  const defaults: Prefs = { services: "hulu,netflix" };
  it("is kept as `mine` (never treated as a service called mine), on every page that has services", () => {
    expect(canonicalParams({ services: "mine", rt: "80" }, "home").services).toBe("mine");
    expect(canonicalParams({ services: "mine" }, "tv").services).toBe("mine");
    expect(canonicalParams({ services: "mine" }, "theaters").services).toBeUndefined();
  });
  it("resolves to my saved services for a query, or to no service filter when I have none", () => {
    expect(resolveViewParams({ services: "mine", rt: "80" }, "hulu,netflix")).toEqual({ services: "hulu,netflix", rt: "80" });
    expect(resolveViewParams({ services: "mine", rt: "80" }, "")).toEqual({ rt: "80" });
    const pinned = { services: "max", rt: "80" };
    expect(resolveViewParams(pinned, "hulu")).toBe(pinned);
  });
  it("matches the page when it shows my services, and stops matching when my services change", () => {
    const view = { services: "mine", rt: "80", lang: "en" };
    const page = { services: "hulu,netflix", rt: "80", lang: "en" };
    expect(matchesView(page, view, "home", "hulu,netflix")).toBe(true);
    expect(matchesView(page, view, "home", "hulu,netflix,max")).toBe(false);
    expect(matchesView({ rt: "80", lang: "en" }, view, "home", "")).toBe(true);
  });
  it("the URL for it never writes services (my defaults already say it)", () => {
    expect(viewToUrlParams({ services: "mine", rt: "80" }, defaults, "home")).toEqual({ rt: "80" });
    expect(viewToUrlParams({ services: "mine", rt: "80" }, {}, "home")).toEqual({ rt: "80" });
    // a pinned set different from my defaults is written
    expect(viewToUrlParams({ services: "max", rt: "80" }, defaults, "home")).toEqual({ services: "max", rt: "80" });
  });
});

describe("smart list input schemas", () => {
  const id = "5a6a3f0e-8d2b-4b64-9d6c-0f3a8f4b1c11";
  it("pin, seen, make-a-list and counts take uuids (and a boolean)", () => {
    expect(pinViewInput.safeParse({ id, pinned: true }).success).toBe(true);
    expect(pinViewInput.safeParse({ id, pinned: "yes" }).success).toBe(false);
    expect(pinViewInput.safeParse({ id: "1", pinned: true }).success).toBe(false);
    expect(seenViewInput.safeParse({ id }).success).toBe(true);
    expect(seenViewInput.safeParse({ id: "x" }).success).toBe(false);
    expect(makeListInput.safeParse({ id }).success).toBe(true);
    expect(viewCountsInput.safeParse({ ids: [id] }).success).toBe(true);
    expect(viewCountsInput.safeParse({ ids: ["nope"] }).success).toBe(false);
    expect(viewCountsInput.safeParse({ ids: Array(61).fill(id) }).success).toBe(false);
  });
});

describe("editing a smart list's page: the edit marker", () => {
  const mine: Prefs = { services: "netflix,hulu" };
  const listParams = canonicalParams({ rt: "80", genres: "27", sort: "imdb", services: "mine" }, "home");
  /** What the visitor's click does: the new explicit URL params on top of what is shown, then where the page goes, then what the server renders. */
  const edit = (current: Record<string, string>, changes: Record<string, string | null>, view = listParams, defaults: Prefs = mine) => {
    const changed = applyChanges(current, defaults, changes);
    const query = smartListQuery(changed, view, defaults, "home");
    return { changed, query, page: readSmartListUrl(query ?? {}, view, defaults, "home") };
  };
  const shown = viewToUrlParams(listParams, mine, "home");

  it("a saved list is the bare URL, and a bare URL shows the saved list", () => {
    expect(readSmartListUrl({}, listParams, mine, "home")).toEqual({ editing: false, url: shown, since: null });
    expect(smartListQuery(shown, listParams, mine, "home")).toBeNull();
  });
  it("editing every filter down to the defaults is an edit, not the saved list (it used to snap back)", () => {
    const r = edit(shown, { rt: null, genres: null, sort: null });
    expect(r.changed).toEqual({}); // nothing left in the URL…
    expect(r.query).toEqual({ edit: "1" }); // …but the marker says "editing"
    expect(r.page).toEqual({ editing: true, url: {}, since: null });
    // so the page shows the defaults, which differ from the saved list
    expect(matchesView(effectiveParams(mine, r.page.url), listParams, "home", "hulu,netflix")).toBe(false);
  });
  it("a sort-only list edited back to Newest stays edited", () => {
    const sortOnly = canonicalParams({ sort: "imdb" }, "home");
    const shownSort = viewToUrlParams(sortOnly, {}, "home");
    expect(shownSort).toEqual({ sort: "imdb" });
    const r = edit(shownSort, { sort: "newest" }, sortOnly, {});
    expect(r.changed).toEqual({});
    expect(r.query).toEqual({ edit: "1" });
    expect(r.page.editing).toBe(true);
    expect(r.page.url).toEqual({}); // Newest
  });
  it("a change keeps the filters and adds the marker; the marker never reaches the filters", () => {
    const r = edit(shown, { rt: "90" });
    expect(r.query).toEqual({ rt: "90", genres: "27", sort: "imdb", edit: "1" });
    expect(r.page.url).toEqual({ rt: "90", genres: "27", sort: "imdb" });
    expect(Object.keys(r.page.url)).not.toContain("edit");
  });
  it("changing back to the saved filters returns to the bare path", () => {
    const first = edit(shown, { rt: "90" });
    expect(edit(first.page.url, { rt: "80" }).query).toBeNull();
    const empty = edit(shown, { rt: null, genres: null, sort: null });
    expect(edit(empty.page.url, { rt: "80", genres: "27", sort: "imdb" }).query).toBeNull();
  });
  it("services=mine keeps meaning my services: editing around it and back is the saved list; changing the services is an edit", () => {
    expect(edit(shown, { genres: null }).query).toEqual({ rt: "80", sort: "imdb", edit: "1" });
    expect(edit(shown, { services: "max" }).query).toMatchObject({ services: "max", edit: "1" });
    // "no services" under default services is written as an explicit empty value and is an edit too
    expect(edit(shown, { services: null }).query).toMatchObject({ services: "", edit: "1" });
  });
  it("the marker can carry the visit's day, so 'new' is measured the same way before and after the visit was recorded", () => {
    const changed = { rt: "90" };
    const q = smartListQuery(changed, listParams, mine, "home", "2026-11-20");
    expect(q).toEqual({ rt: "90", edit: "2026-11-20" });
    expect(readSmartListUrl(q!, listParams, mine, "home")).toMatchObject({ editing: true, since: "2026-11-20", url: { rt: "90" } });
    // junk in the marker is just "1"
    expect(smartListQuery(changed, listParams, mine, "home", "yesterday")).toEqual({ rt: "90", edit: "1" });
    expect(readSmartListUrl({ edit: "'; drop table", rt: "90" }, listParams, mine, "home").since).toBeNull();
  });
  it("an old link with filters but no marker is still an edit; unrelated params are not", () => {
    expect(readSmartListUrl({ rt: "90" }, listParams, mine, "home")).toMatchObject({ editing: true, url: { rt: "90" } });
    expect(readSmartListUrl({ utm_source: "x" }, listParams, mine, "home")).toEqual({ editing: false, url: shown, since: null });
  });
  it("TV: the same", () => {
    const tv = canonicalParams({ status: "returning", sort: "imdb" }, "tv");
    const shownTv = viewToUrlParams(tv, {}, "tv");
    const changed = applyChanges(shownTv, {}, { status: null, sort: null });
    expect(changed).toEqual({});
    const q = smartListQuery(changed, tv, {}, "tv");
    expect(q).toEqual({ edit: "1" });
    expect(readSmartListUrl(q!, tv, {}, "tv")).toMatchObject({ editing: true, url: {} });
  });
});
