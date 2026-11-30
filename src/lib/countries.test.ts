import { describe, expect, it } from "vitest";
import { COUNTRIES, DEFAULT_COUNTRY, effectiveCountry, parseCountry, selectableCountries, syncCountries, todayIn } from "./countries";

describe("countries", () => {
  it("parses only known codes, case-insensitively", () => {
    expect(parseCountry("us")).toBe("US");
    expect(parseCountry(" CA ")).toBe("CA");
    for (const bad of ["", "GB", "usa", null, undefined, 3, {}, "__proto__", "constructor"]) expect(parseCountry(bad)).toBeNull();
  });
  it("the US is synced, selectable and the default; every code is two upper-case letters", () => {
    expect(syncCountries()).toContain("US");
    expect(selectableCountries()).toContain("US");
    expect(DEFAULT_COUNTRY).toBe("US");
    for (const c of Object.keys(COUNTRIES)) expect(c).toMatch(/^[A-Z]{2}$/);
  });
  it("a choice that isn't selectable falls back to the default", () => {
    expect(effectiveCountry("CA")).toBe(COUNTRIES.CA.selectable ? "CA" : "US");
    expect(effectiveCountry("zz")).toBe("US");
    expect(effectiveCountry(null)).toBe("US");
  });
  it("today follows the country's own calendar", () => {
    const t = new Date("2026-12-05T03:30:00Z"); // evening of Dec 4 in Toronto and New York
    expect(todayIn("US", t)).toBe("2026-12-04");
    expect(todayIn("CA", t)).toBe("2026-12-04");
    expect(todayIn("US", new Date("2026-12-05T12:00:00Z"))).toBe("2026-12-05");
  });
});
