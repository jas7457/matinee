import { describe, expect, it } from "vitest";
import { heroStatusText, releaseStatus, searchStatusFromTmdb, statusLabel } from "./movie-status";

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
    expect(releaseStatus({ ...base, usTheatricalDate: "2027-03-06" })).toEqual({ kind: "coming", date: "2027-03-06", via: "theaters" });
    expect(releaseStatus({ ...base, usDigitalDate: "2026-12-01" })).toEqual({ kind: "coming", date: "2026-12-01", via: "home", service: null });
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

describe("coming soon: what the date is", () => {
  const soon = { ...base, offerTypes: [], today: "2026-11-23" };
  it("a future theatrical opening reads 'In theaters <date>'", () => {
    const s = releaseStatus({ ...soon, usTheatricalDate: "2026-12-05" });
    expect(s).toEqual({ kind: "coming", date: "2026-12-05", via: "theaters" });
    expect(heroStatusText(s)).toBe("In theaters Dec 5");
  });
  it("a streaming premiere reads 'On <service> <date>' and plain digital 'Digital <date>'", () => {
    const withService = releaseStatus({ ...soon, usDigitalDate: "2026-12-12", upcomingHome: { date: "2026-12-12", serviceName: "Netflix" } });
    expect(heroStatusText(withService)).toBe("On Netflix Dec 12");
    const plain = releaseStatus({ ...soon, usTheatricalDate: "2026-06-01", usDigitalDate: "2026-12-09", upcomingHome: { date: "2026-12-09", serviceName: null } });
    expect(heroStatusText(plain)).toBe("Digital Dec 9");
    expect(heroStatusText(releaseStatus({ ...soon, usDigitalDate: "2026-12-09" }))).toBe("Digital Dec 9"); // not stored as upcoming (junk filter), still a TMDB digital date
  });
  it("the service only goes with the date it was stored for", () => {
    const s = releaseStatus({ ...soon, usDigitalDate: "2026-12-09", upcomingHome: { date: "2026-12-12", serviceName: "Netflix" } });
    expect(heroStatusText(s)).toBe("Digital Dec 9");
  });
  it("dates that aren't a US digital date keep the plain wording (physical, MDBList, TMDB's own)", () => {
    expect(heroStatusText(releaseStatus({ ...soon, usPhysicalDate: "2026-12-20" }))).toBe("Coming Dec 20, 2026");
    expect(heroStatusText(releaseStatus({ ...soon, tmdbReleaseDate: "2027-02-01" }))).toBe("Coming Feb 1, 2027");
  });
  it("another year shows the year", () => {
    expect(heroStatusText(releaseStatus({ ...soon, usTheatricalDate: "2027-01-15" }))).toBe("In theaters Jan 15, 2027");
  });
});

describe("coming soon: release-day gap and MDBList's digital date", () => {
  const soon = { ...base, offerTypes: [], today: "2026-11-23" };
  it("a home date that came today, with nothing streaming yet, is 'Out today' (not 'Not streaming in the US')", () => {
    // The Samurai and the Prisoner: theatrical in July, digital today, no service yet.
    const s = releaseStatus({ ...soon, usTheatricalDate: "2026-07-31", usDigitalDate: "2026-11-23", upcomingHome: { date: "2026-11-23", serviceName: null } });
    expect(s).toMatchObject({ kind: "coming", date: "2026-11-23", via: "home", out: true });
    expect(heroStatusText(s)).toBe("Out today");
    expect(statusLabel(s, soon.today)).toBe("Out today");
  });
  it("a past day says what is going on: 'Out Nov 21 · arriving on services'", () => {
    const s = releaseStatus({ ...soon, usDigitalDate: "2026-11-21", upcomingHome: { date: "2026-11-21", serviceName: "Netflix" } });
    expect(heroStatusText(s)).toBe("Out Nov 21 · arriving on services");
    expect(statusLabel(s, soon.today)).toBe("Out Nov 21");
  });
  it("leaves when it is on a service, after the grace period, or when no date was stored", () => {
    expect(releaseStatus({ ...soon, offerTypes: ["rent"], usDigitalDate: "2026-11-23", upcomingHome: { date: "2026-11-23", serviceName: null } })).toEqual({ kind: "streaming", rentBuyOnly: true });
    expect(releaseStatus({ ...soon, usDigitalDate: "2026-11-10", upcomingHome: { date: "2026-11-10", serviceName: null } }).kind).toBe("none");
    expect(releaseStatus({ ...soon, usDigitalDate: "2026-11-23" }).kind).toBe("none");
  });
  it("MDBList's digital date stored as the home date reads 'Digital Nov 24' (a real date, plain digital)", () => {
    const s = releaseStatus({ ...soon, usTheatricalDate: "2026-06-01", mdblistDigitalDate: "2026-11-24", upcomingHome: { date: "2026-11-24", serviceName: null } });
    expect(s).toMatchObject({ kind: "coming", date: "2026-11-24", via: "home" });
    expect(heroStatusText(s)).toBe("Digital Nov 24");
  });
});
