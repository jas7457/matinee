import { describe, expect, it } from "vitest";
import { arrivalDay, isNewArrival, shortDay, sinceDay, smartListHref, summarizeView } from "./smart-list";
import { suggestName } from "@/components/filters/save-smart-list";

const names = { genreName: (id: number) => ({ 27: "Horror", 35: "Comedy", 18: "Drama", 10749: "Romance" })[id], serviceName: (k: string) => ({ netflix: "Netflix", max: "Max", hulu: "Hulu" })[k] };

describe("sinceDay / isNewArrival", () => {
  it("the day is the US (Eastern) calendar day of the last look, not UTC", () => {
    expect(sinceDay("2026-11-20T15:00:00Z")).toBe("2026-11-20");
    expect(sinceDay("2026-11-21T03:30:00Z")).toBe("2026-11-20"); // 10:30 pm in New York
    expect(sinceDay("2026-11-21T05:30:00Z")).toBe("2026-11-21");
  });
  it("new = arrived strictly after that day; no date or no last look = never new", () => {
    expect(isNewArrival("2026-11-21", "2026-11-20")).toBe(true);
    expect(isNewArrival("2026-11-20", "2026-11-20")).toBe(false);
    expect(isNewArrival("2026-11-19", "2026-11-20")).toBe(false);
    expect(isNewArrival(null, "2026-11-20")).toBe(false);
    expect(isNewArrival(undefined, "2026-11-20")).toBe(false);
    expect(isNewArrival("2026-11-21", null)).toBe(false);
  });
  it("the arrival day is the later of the release date and the day it was first seen there (a missing one is ignored)", () => {
    expect(arrivalDay("2020-03-01", "2026-11-22")).toBe("2026-11-22"); // an old title that just landed
    expect(arrivalDay("2026-11-22", "2026-11-20")).toBe("2026-11-22"); // out after we first saw it (a corrected date)
    expect(arrivalDay("2026-11-22", null)).toBe("2026-11-22");
    expect(arrivalDay(null, "2026-11-22")).toBe("2026-11-22");
    expect(arrivalDay(null, undefined)).toBeNull();
    expect(isNewArrival(arrivalDay("2020-03-01", "2026-11-22"), "2026-11-20")).toBe(true);
  });
  it("short day and href", () => {
    expect(shortDay("2026-11-05")).toBe("Nov 5");
    expect(shortDay("2026-01-31")).toBe("Jan 31");
    expect(smartListHref("abc")).toBe("/v/abc");
  });
});

describe("summarizeView", () => {
  it("one line of what the list filters", () => {
    expect(summarizeView({ genres: "27", len: "100", rt: "60", lang: "en", released: "all" }, "home", names)).toBe("Horror · Under 1h 40 · Tomatometer 60+");
    expect(summarizeView({ services: "netflix", rt: "80", lang: "en", released: "all" }, "home", names)).toBe("Netflix · Tomatometer 80+");
    expect(summarizeView({ services: "mine", genres: "35,10749,18", lang: "en", released: "all" }, "home", names)).toBe("My services · Comedy, Romance +1");
    expect(summarizeView({ services: "netflix,max,hulu" , lang: "en" }, "home", names)).toBe("Netflix, Max +1");
  });
  it("Coming soon, language, year, status, how you watch and a sort", () => {
    expect(summarizeView({ when: "soon", services: "max", lang: "en" }, "home", names)).toBe("Coming soon · Max");
    expect(summarizeView({ lang: "all", sort: "imdb" }, "theaters", names)).toBe("Any language · best IMDb first");
    expect(summarizeView({ released: "2020-", types: "free,rent", lang: "en" }, "home", names)).toBe("Free, Rent · 2020 & later");
    expect(summarizeView({ status: "returning", genres: "18", lang: "en", released: "all" }, "tv", names)).toBe("Drama · Returning");
  });
  it("nothing filtered reads 'Everything'; unknown genres and services never break it", () => {
    expect(summarizeView({ lang: "en", released: "all" }, "home", names)).toBe("Everything");
    expect(summarizeView({ genres: "999", services: "zzz", lang: "en" }, "home", names)).toBe("zzz · Genre");
  });
  it("renders as plain text only (service keys are the only free text and are well-formed)", () => {
    expect(summarizeView({ services: "<b>x</b>", lang: "en" }, "home", { genreName: () => undefined, serviceName: () => undefined })).not.toContain("undefined");
  });
});

describe("suggestName", () => {
  it("keeps a short summary, cuts a long one at a '·', and gives nothing for an unfiltered page", () => {
    expect(suggestName("Horror · Under 1h 40")).toBe("Horror · Under 1h 40");
    expect(suggestName("Everything")).toBe("");
    const long = suggestName("Comedy, Romance +1 · Tomatometer 80+ · IMDb 7+ · Under 1h 40 · Free");
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith("·")).toBe(false);
    expect(long).toMatch(/^Comedy, Romance \+1/);
  });
});
