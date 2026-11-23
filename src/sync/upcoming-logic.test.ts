import { describe, expect, it } from "vitest";
import { SYNC_CONFIG } from "./config";
import { extractUsReleases, isNotable, serviceFromNote, shiftDay, upcomingFields, type UpcomingInput } from "./upcoming-logic";

const TODAY = "2026-11-23";
const day = (n: number) => shiftDay(TODAY, n);
const cfg = SYNC_CONFIG.upcoming;

const base = (o: Partial<UpcomingInput> = {}): UpcomingInput => ({
  adult: false, runtime: 110, posterPath: "/p.jpg", popularity: 40, voteCount: 0, hasCertification: false,
  usTheatricalDate: null, usDigitalDate: null, usPhysicalDate: null, releases: [], isAvailable: false, onServices: [], ...o,
});
const theatrical = (date: string, o: Partial<UpcomingInput> = {}) =>
  base({ usTheatricalDate: date, releases: [{ type: 3, date, note: "" }], ...o });
const digital = (date: string, note = "", o: Partial<UpcomingInput> = {}) =>
  base({ usDigitalDate: date, releases: [{ type: 4, date, note }], ...o });

describe("serviceFromNote", () => {
  it("reads TMDB's release note as one of our services", () => {
    expect(serviceFromNote("Netflix")).toBe("netflix");
    expect(serviceFromNote("Netflix ")).toBe("netflix");
    expect(serviceFromNote("Prime Video")).toBe("prime-video");
    expect(serviceFromNote("Amazon Prime Video")).toBe("prime-video");
    expect(serviceFromNote("Apple TV")).toBe("apple-tv");
    expect(serviceFromNote("HBO Max")).toBe("hbo-max");
    expect(serviceFromNote("Disney+ / Hallmark+ / Hulu")).toBe("disney-plus"); // the first one named
    expect(serviceFromNote("Hulu / FOX One")).toBe("hulu");
    expect(serviceFromNote("Paramount+")).toBe("paramount-plus");
    expect(serviceFromNote("Mubi")).toBe("mubi");
    expect(serviceFromNote("MGM+")).toBe("mgm-plus");
  });
  it("is null for an empty note and for notes that aren't a service we know", () => {
    for (const n of ["", "  ", null, undefined, "Subtitled Version", "Streaming", "YouTube", "Not an official release date", "not the actual date just an estimate", "Tribeca Festival", "4K Ultra HD / Blu-ray / DVD"]) {
      expect(serviceFromNote(n)).toBeNull();
    }
  });
  it("ignores an essay in the note field", () => {
    expect(serviceFromNote("The movie is being released exclusively on my YouTube channel this year and hopefully on Netflix in the future. ".repeat(2))).toBeNull();
  });
});

describe("extractUsReleases", () => {
  it("keeps only US entries (date as YYYY-MM-DD, notes) and sees a certification", () => {
    const r = extractUsReleases([
      { iso_3166_1: "FR", release_dates: [{ type: 3, release_date: "2026-12-01T00:00:00.000Z" }] },
      { iso_3166_1: "US", release_dates: [{ type: 4, release_date: "2026-12-02T00:00:00.000Z", note: "Netflix", certification: "R" }, { type: 3, release_date: "2026-11-06T00:00:00.000Z" }] },
    ]);
    expect(r.releases).toEqual([{ type: 4, date: "2026-12-02", note: "Netflix" }, { type: 3, date: "2026-11-06", note: "" }]);
    expect(r.hasCertification).toBe(true);
    expect(extractUsReleases(undefined)).toEqual({ releases: [], hasCertification: false });
  });
});

describe("upcomingFields: theatrical", () => {
  it("lists a US theatrical date after today (tomorrow counts, today doesn't)", () => {
    expect(upcomingFields(theatrical(day(1)), TODAY).theatricalDate).toBe(day(1));
    expect(upcomingFields(theatrical(day(90)), TODAY).theatricalDate).toBe(day(90));
    expect(upcomingFields(theatrical(day(0)), TODAY).theatricalDate).toBeNull(); // opens today: it is "Now"
    expect(upcomingFields(theatrical(day(-3)), TODAY).theatricalDate).toBeNull();
  });
  it("a date past the window is not listed yet", () => {
    expect(upcomingFields(theatrical(day(cfg.theatricalWindowDays)), TODAY).theatricalDate).not.toBeNull();
    expect(upcomingFields(theatrical(day(cfg.theatricalWindowDays + 1)), TODAY).theatricalDate).toBeNull();
  });
  it("a movie that already opened (an earlier US date) isn't upcoming, even with a later wide date", () => {
    const m = base({ usTheatricalDate: day(-10), releases: [{ type: 2, date: day(-10), note: "" }, { type: 3, date: day(5), note: "" }] });
    expect(upcomingFields(m, TODAY).theatricalDate).toBeNull();
  });
  it("an old movie's re-release doesn't count (first-release cutoff)", () => {
    const m = base({ usTheatricalDate: "1977-05-25", releases: [{ type: 2, date: day(10), note: "Re-Release" }] });
    expect(upcomingFields(m, TODAY).theatricalDate).toBeNull();
  });
});

describe("upcomingFields: at home (real announced dates only)", () => {
  it("plain digital date: 'Digital', no service", () => {
    expect(upcomingFields(digital(day(10)), TODAY)).toEqual({ theatricalDate: null, homeDate: day(10), homeService: null });
  });
  it("a note naming a service is a streaming premiere on it", () => {
    expect(upcomingFields(digital(day(10), "Netflix"), TODAY)).toEqual({ theatricalDate: null, homeDate: day(10), homeService: "netflix" });
  });
  it("never guesses: no date, no entry; physical dates and our fallback home date are not used", () => {
    expect(upcomingFields(base(), TODAY)).toEqual({ theatricalDate: null, homeDate: null, homeService: null });
    const physicalOnly = base({ usPhysicalDate: day(20), releases: [{ type: 5, date: day(20), note: "Blu-ray" }] });
    expect(upcomingFields(physicalOnly, TODAY).homeDate).toBeNull();
    // a theatrical opening ahead with no digital date announced: nothing at home (the typical +45 days is NOT assumed)
    expect(upcomingFields(theatrical(day(30)), TODAY).homeDate).toBeNull();
  });
  it("dates must be after today and inside the window", () => {
    expect(upcomingFields(digital(day(0)), TODAY).homeDate).toBeNull();
    expect(upcomingFields(digital(day(-1)), TODAY).homeDate).toBeNull();
    expect(upcomingFields(digital(day(cfg.homeWindowDays)), TODAY).homeDate).not.toBeNull();
    expect(upcomingFields(digital(day(cfg.homeWindowDays + 1)), TODAY).homeDate).toBeNull();
  });
  it("a note we can't read as a service makes the entry unreliable", () => {
    for (const note of ["not the actual date just an estimate", "Not an official release date", "Subtitled Version", "YouTube", "Streaming"]) {
      expect(upcomingFields(digital(day(10), note), TODAY).homeDate).toBeNull();
    }
  });
  it("takes the earliest announced date; on a tie the streaming premiere", () => {
    const m = base({
      usDigitalDate: day(5),
      releases: [{ type: 4, date: day(20), note: "Netflix" }, { type: 4, date: day(5), note: "" }, { type: 4, date: day(5), note: "Hulu" }],
    });
    expect(upcomingFields(m, TODAY)).toMatchObject({ homeDate: day(5), homeService: "hulu" });
    expect(upcomingFields(base({ releases: [{ type: 4, date: day(20), note: "Netflix" }, { type: 4, date: day(9), note: "" }] }), TODAY)).toMatchObject({ homeDate: day(9), homeService: null });
  });
  it("a home date before the theatrical date is bad data", () => {
    const m = base({ usTheatricalDate: day(30), releases: [{ type: 3, date: day(30), note: "" }, { type: 4, date: day(10), note: "" }] });
    expect(upcomingFields(m, TODAY).homeDate).toBeNull();
  });
  it("already at home: only a streaming premiere on a service it isn't on yet counts", () => {
    const at = (note: string, onServices: string[]) => upcomingFields(digital(day(10), note, { isAvailable: true, onServices, usTheatricalDate: day(-60) }), TODAY);
    expect(at("", ["peacock"]).homeDate).toBeNull(); // plain digital, it's already out
    expect(at("Netflix", ["peacock"])).toMatchObject({ homeDate: day(10), homeService: "netflix" });
    expect(at("Netflix", ["netflix"]).homeDate).toBeNull(); // already on it
  });
  it("respects the first-release cutoff: an old movie coming to a service stays out", () => {
    const old = digital(day(10), "Netflix", { isAvailable: true, usTheatricalDate: "2023-03-03" });
    expect(upcomingFields(old, TODAY).homeDate).toBeNull();
    const recent = digital(day(10), "Netflix", { isAvailable: true, usTheatricalDate: "2025-01-31" });
    expect(upcomingFields(recent, TODAY).homeDate).toBe(day(10));
  });
});

describe("junk filter for unreleased films", () => {
  const n = (o: Partial<UpcomingInput> = {}) => isNotable({ ...base(), ...o });
  it("needs a poster, not adult, runtime ≥ 60 (or unknown)", () => {
    expect(n()).toBe(true);
    expect(n({ posterPath: null })).toBe(false);
    expect(n({ adult: true })).toBe(false);
    expect(n({ runtime: 59 })).toBe(false);
    expect(n({ runtime: null })).toBe(true);
    expect(n({ runtime: 0 })).toBe(true);
  });
  it("popularity decides (no votes yet); a certification or a service premiere lowers the bar; votes count", () => {
    expect(n({ popularity: cfg.minPopularity })).toBe(true);
    expect(n({ popularity: cfg.minPopularity - 0.1 })).toBe(false);
    expect(n({ popularity: cfg.minPopularityWithSignal, hasCertification: true })).toBe(true);
    expect(n({ popularity: cfg.minPopularityWithSignal - 0.1, hasCertification: true })).toBe(false);
    expect(isNotable({ ...base(), popularity: cfg.minPopularityWithSignal }, true)).toBe(true); // a streaming premiere
    expect(n({ popularity: 0.5, voteCount: cfg.minTmdbVotes })).toBe(true);
    expect(n({ popularity: null, voteCount: null })).toBe(false);
  });
  it("junk movies get no upcoming dates at all", () => {
    expect(upcomingFields(theatrical(day(10), { popularity: 0.4 }), TODAY).theatricalDate).toBeNull();
    expect(upcomingFields(digital(day(10), "", { posterPath: null }), TODAY).homeDate).toBeNull();
    expect(upcomingFields(digital(day(10), "Netflix", { popularity: 2 }), TODAY).homeService).toBe("netflix"); // service premiere: lower bar
  });
});
