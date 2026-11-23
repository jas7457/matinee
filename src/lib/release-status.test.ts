import { describe, expect, it } from "vitest";
import { heroStatusText, releaseStatus, searchStatusFromTmdb, statusLabel } from "./release-status";

const today = "2026-11-23";
const base = { offerTypes: [], usTheatricalDate: null, today };

describe("releaseStatus", () => {
  it("streaming wins over everything", () => {
    expect(releaseStatus({ ...base, offerTypes: ["flatrate", "rent"], usTheatricalDate: "2026-11-01" })).toEqual({ kind: "streaming", rentBuyOnly: false });
    expect(releaseStatus({ ...base, offerTypes: ["ads"] })).toEqual({ kind: "streaming", rentBuyOnly: false });
  });
  it("rent/buy only is flagged", () => {
    expect(releaseStatus({ ...base, offerTypes: ["rent", "buy"] })).toEqual({ kind: "streaming", rentBuyOnly: true });
  });
  it("in theaters: theatrical date in the past, not at home yet", () => {
    expect(releaseStatus({ ...base, usTheatricalDate: "2026-11-01" }).kind).toBe("theaters");
    expect(releaseStatus({ ...base, usTheatricalDate: "2026-11-01", usDigitalDate: "2026-12-10" })).toEqual({ kind: "theaters" });
  });
  it("the theaters flag counts even when dates are missing", () => {
    expect(releaseStatus({ ...base, inTheaters: true }).kind).toBe("theaters");
  });
  it("coming: a future US theatrical date, else a future home date, else TMDB's date", () => {
    expect(releaseStatus({ ...base, usTheatricalDate: "2027-03-06" })).toEqual({ kind: "coming", date: "2027-03-06" });
    expect(releaseStatus({ ...base, usDigitalDate: "2026-12-01" })).toEqual({ kind: "coming", date: "2026-12-01" });
    expect(releaseStatus({ ...base, tmdbReleaseDate: "2027-07-17" })).toEqual({ kind: "coming", date: "2027-07-17" });
  });
  it("not streaming in the US: old releases, or a theatrical run long over", () => {
    expect(releaseStatus({ ...base, usTheatricalDate: "1994-10-14" })).toEqual({ kind: "none" });
    expect(releaseStatus({ ...base, usTheatricalDate: "2026-02-01" })).toEqual({ kind: "none" });
    expect(releaseStatus({ ...base, usTheatricalDate: "2026-10-01", usDigitalDate: "2026-11-10" })).toEqual({ kind: "none" });
    expect(releaseStatus({ ...base, tmdbReleaseDate: "1999-01-01" })).toEqual({ kind: "none" });
    expect(releaseStatus(base)).toEqual({ kind: "none" });
  });
});

describe("labels", () => {
  it("formats the list and hero texts", () => {
    expect(statusLabel({ kind: "theaters" }, today)).toBe("In theaters");
    expect(statusLabel({ kind: "coming", date: "2027-03-06" }, today)).toBe("Coming Mar 6, 2027");
    expect(statusLabel({ kind: "coming", date: "2026-12-25" }, today)).toBe("Coming Dec 25");
    expect(statusLabel({ kind: "none" }, today)).toBe("");
    expect(heroStatusText({ kind: "none" })).toBe("Not streaming in the US");
    expect(heroStatusText({ kind: "coming", date: "2027-03-06" })).toBe("Coming Mar 6, 2027");
  });
  it("TMDB-only results are coming or nothing", () => {
    expect(searchStatusFromTmdb("2027-01-01", today).kind).toBe("coming");
    expect(searchStatusFromTmdb("2020-01-01", today).kind).toBe("none");
    expect(searchStatusFromTmdb(null, today).kind).toBe("none");
    expect(searchStatusFromTmdb("", today).kind).toBe("none");
  });
});
