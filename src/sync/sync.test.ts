import { SYNC_CONFIG } from "./config";
import { describe, expect, it } from "vitest";
import mdbItem from "../lib/__fixtures__/mdblist-item.json";
import tmdbMovie from "../lib/__fixtures__/tmdb-movie.json";
import { itemTmdbId, parseRatings } from "../lib/mdblist";
import { mapProvider, normalizeProviderName } from "../lib/services";
import type { TmdbMovieDetails } from "../lib/tmdb";
import { detailsDue } from "./run";
import {
  detailsEveryDays,
  extractAvailability,
  extractUsReleaseDates,
  homeReleaseDate,
  looksLikePreorder,
  isListed,
  refreshIntervalDays,
  sortTitle,
  type ListingInput,
} from "./logic";

const movie = tmdbMovie as unknown as TmdbMovieDetails;

describe("release dates", () => {
  it("uses only US dates; earliest theatrical/limited", () => {
    expect(extractUsReleaseDates(movie.release_dates?.results)).toEqual({
      usTheatricalDate: "2026-02-06",
      usDigitalDate: "2026-03-20",
      usPhysicalDate: "2026-04-14",
    });
  });
  it("handles missing US data", () => {
    expect(extractUsReleaseDates([{ iso_3166_1: "FR", release_dates: [{ type: 4, release_date: "2026-01-01T00:00:00Z" }] }]))
      .toEqual({ usTheatricalDate: null, usDigitalDate: null, usPhysicalDate: null });
    expect(extractUsReleaseDates(undefined).usDigitalDate).toBeNull();
  });
});

describe("home release date", () => {
  it("is the least non-null of digital, physical, first seen", () => {
    const base = { usTheatricalDate: "2026-02-06", usDigitalDate: null, usPhysicalDate: null, firstSeenAvailable: null, trackingStarted: "2026-11-23" };
    // digital date wins; MDBList digital is the fallback; physical counts too
    expect(homeReleaseDate({ ...base, usDigitalDate: "2026-03-20", usPhysicalDate: "2026-04-14" })).toBe("2026-03-20");
    expect(homeReleaseDate({ ...base, mdblistDigitalDate: "2026-03-10" })).toBe("2026-03-10");
    expect(homeReleaseDate({ ...base, usPhysicalDate: "2026-04-14" })).toBe("2026-04-14");
    // first seen on the first sync day is NOT a release date → falls back to theatrical
    expect(homeReleaseDate({ ...base, firstSeenAvailable: "2026-11-23" })).toBe("2026-02-06");
    // first seen after tracking started is trusted
    expect(homeReleaseDate({ ...base, usTheatricalDate: "2026-11-01", firstSeenAvailable: "2026-11-25" })).toBe("2026-11-25");
    // seen at home before the digital date → capped at first seen
    expect(homeReleaseDate({ ...base, usDigitalDate: "2026-12-01", firstSeenAvailable: "2026-11-23" })).toBe("2026-11-23");
    // streamed before a later theatrical date → the day we saw it wins
    expect(homeReleaseDate({ ...base, usTheatricalDate: "2026-12-05", usDigitalDate: "2026-11-24", firstSeenAvailable: "2026-11-24" })).toBe("2026-11-24");
    // never before theatrical
    expect(homeReleaseDate({ ...base, mdblistDigitalDate: "2025-10-01" })).toBe("2026-02-06");
    expect(homeReleaseDate({ ...base, usTheatricalDate: null })).toBeNull();
  });
});

describe("availability + service mapping", () => {
  it("extracts unique US rows only", () => {
    const { rows } = extractAvailability(movie);
    expect(rows).toEqual([
      { providerId: 8, type: "flatrate" },
      { providerId: 1796, type: "flatrate" },
      { providerId: 2, type: "rent" },
      { providerId: 2, type: "buy" },
    ]);
  });
  it("merges variants into one service", () => {
    expect(mapProvider({ provider_id: 1796, provider_name: "Netflix Standard with Ads" }).key).toBe("netflix");
    expect(mapProvider({ provider_id: 1825, provider_name: "HBO Max Amazon Channel" }).key).toBe("hbo-max");
    expect(mapProvider({ provider_id: 9999, provider_name: "Max Amazon Channel" }).key).toBe("hbo-max");
    expect(mapProvider({ provider_id: 9, provider_name: "Amazon Prime Video" })).toMatchObject({ key: "prime-video", isFeatured: true });
  });
  it("keeps Apple TV store separate from the subscription", () => {
    expect(mapProvider({ provider_id: 350, provider_name: "Apple TV Plus" }).key).toBe("apple-tv");
    expect(mapProvider({ provider_id: 2, provider_name: "Apple TV" }).key).toBe("apple-tv-store");
  });
  it("merges real-world variants seen in TMDB data", () => {
    expect(mapProvider({ provider_id: 2303, provider_name: "Paramount Plus Premium" }).key).toBe("paramount-plus");
    expect(mapProvider({ provider_id: 2616, provider_name: "Paramount Plus Essential" }).key).toBe("paramount-plus");
    expect(mapProvider({ provider_id: 2243, provider_name: "Apple TV Amazon Channel" }).key).toBe("apple-tv");
    expect(mapProvider({ provider_id: 2244, provider_name: "Apple TV+ Amazon Channel" }).key).toBe("apple-tv");
    expect(mapProvider({ provider_id: 528, provider_name: "AMC+ Amazon Channel" }).name).toBe("AMC+");
  });
  it("auto-creates services for unmapped providers", () => {
    expect(mapProvider({ provider_id: 9991, provider_name: "Bloodstream" })).toEqual({ key: "bloodstream", name: "Bloodstream", isFeatured: false, sortOrder: 1000 });
    expect(mapProvider({ provider_id: 9992, provider_name: "Bloodstream Amazon Channel" }).key).toBe("bloodstream");
    expect(mapProvider({ provider_id: 1794, provider_name: "Starz Amazon Channel" }).key).toBe("starz");
    expect(normalizeProviderName("Netflix Standard with Ads")).toBe("netflix");
  });
});

describe("pre-orders", () => {
  const d = { usTheatricalDate: "2026-11-20", usDigitalDate: null, types: ["buy"] };
  it("buy-only right after theatrical release is a pre-order", () => expect(looksLikePreorder(d, "2026-11-23")).toBe(true));
  it("rent available = real home release", () => expect(looksLikePreorder({ ...d, types: ["rent", "buy"] }, "2026-11-23")).toBe(false));
  it("has a digital date = real", () => expect(looksLikePreorder({ ...d, usDigitalDate: "2026-11-22" }, "2026-11-23")).toBe(false));
  it("buy-only before opening day is a pre-order", () => expect(looksLikePreorder(d, "2026-11-10")).toBe(true));
  it("old enough = real", () => expect(looksLikePreorder(d, "2026-12-30")).toBe(false));
});

describe("junk filter", () => {
  // Fixed cutoff so these tests don't depend on the configured one.
  const CFG = { ...SYNC_CONFIG, listFrom: "2026-01-01" };
  const ok: ListingInput = {
    adult: false, runtime: 95, isAvailable: true, usTheatricalDate: "2026-02-06", usDigitalDate: null,
    usPhysicalDate: null, tmdbVoteCount: 50, imdbVotes: null,
  };
  it("lists a normal movie", () => expect(isListed(ok, CFG)).toBe(true));
  it("rejects old releases, unavailable, adult, short", () => {
    expect(isListed({ ...ok, usTheatricalDate: "2025-12-31" }, CFG)).toBe(false);
    expect(isListed({ ...ok, isAvailable: false }, CFG)).toBe(false);
    expect(isListed({ ...ok, adult: true }, CFG)).toBe(false);
    expect(isListed({ ...ok, runtime: 45 }, CFG)).toBe(false);
  });
  it("uses the FIRST US release of any type", () => {
    // digital-only (streaming original) in 2026 counts
    expect(isListed({ ...ok, usTheatricalDate: null, usDigitalDate: "2026-01-10" }, CFG)).toBe(true);
    // 2025 theatrical film that hit digital in 2026 is not new
    expect(isListed({ ...ok, usTheatricalDate: "2025-06-01", usDigitalDate: "2026-01-10" }, CFG)).toBe(false);
    // old film with a new 2026 Blu-ray is not new
    expect(isListed({ ...ok, usTheatricalDate: "2014-05-01", usPhysicalDate: "2026-03-01" }, CFG)).toBe(false);
  });
  it("unknown runtime is allowed", () => expect(isListed({ ...ok, runtime: null }, CFG)).toBe(true));
  it("needs TMDB votes >= 10 or IMDb votes >= 500", () => {
    expect(isListed({ ...ok, tmdbVoteCount: 9 }, CFG)).toBe(false);
    expect(isListed({ ...ok, tmdbVoteCount: 9, imdbVotes: 500 }, CFG)).toBe(true);
    expect(isListed({ ...ok, tmdbVoteCount: 10 }, CFG)).toBe(true);
  });
});

describe("MDBList ratings", () => {
  it("parses scores with counts and treats nulls as missing", () => {
    expect(parseRatings(mdbItem.ratings)).toEqual({
      rtCritic: 88, rtCriticCount: 102, rtAudience: 91, rtAudienceCount: 5000,
      imdbRating: 7.4, imdbVotes: 12345, metacritic: 61, metacriticCount: 30,
      letterboxd: 3.6, letterboxdVotes: null, tmdbScore: 72, tmdbVotes: 900, rtUrl: "/m/example_movie",
    });
  });
  it("handles empty/null input and null fields", () => {
    expect(parseRatings(null).rtCritic).toBeNull();
    expect(parseRatings([{ source: "tomatoes", value: null, score: null, votes: null }]).rtCriticCount).toBeNull();
  });
  it("finds the tmdb id", () => expect(itemTmdbId(mdbItem)).toBe(1001));
});

describe("sortTitle", () => {
  it("lowercases and strips leading articles", () => {
    expect(sortTitle("The Batman")).toBe("batman");
    expect(sortTitle("A Quiet Place")).toBe("quiet place");
    expect(sortTitle("An Education")).toBe("education");
    expect(sortTitle("Anaconda")).toBe("anaconda");
    expect(sortTitle("The")).toBe("the");
  });
});

describe("refresh schedule", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  it("2 / 7 / 30 days by age, 90 beyond five years", () => {
    expect(refreshIntervalDays("2026-05-20", now)).toBe(2);
    expect(refreshIntervalDays("2026-04-15", now)).toBe(7);
    expect(refreshIntervalDays("2026-01-15", now)).toBe(30);
    expect(refreshIntervalDays("2022-01-15", now)).toBe(30);
    expect(refreshIntervalDays("2015-01-15", now)).toBe(90);
  });
});

describe("catalog eras (back to 2000)", () => {
  const ok: ListingInput = {
    adult: false, runtime: 95, isAvailable: true, usTheatricalDate: "2026-02-06", usDigitalDate: null,
    usPhysicalDate: null, tmdbVoteCount: 50, imdbVotes: null,
  };
  const at = (date: string, votes: number, imdb: number | null = null) => ({ ...ok, usTheatricalDate: date, tmdbVoteCount: votes, imdbVotes: imdb });

  it("the catalog starts on 2000-01-01 (first US release of any type)", () => {
    expect(isListed(at("2000-01-01", 500))).toBe(true);
    expect(isListed(at("1999-12-31", 50_000))).toBe(false);
    // an old film with a Blu-ray in 2012 is a 1990s film
    expect(isListed({ ...at("1995-05-01", 50_000), usPhysicalDate: "2012-03-01" })).toBe(false);
    // …but a film whose first US release is its 2008 digital debut is a 2008 film
    expect(isListed({ ...ok, usTheatricalDate: null, usDigitalDate: "2008-03-01", tmdbVoteCount: 500 })).toBe(true);
  });
  it("older eras need more votes: 10 (2025+), 50 (2020-2024), 100 (2000-2019); IMDb votes work too", () => {
    expect(isListed(at("2025-06-01", 10))).toBe(true);
    expect(isListed(at("2025-06-01", 9))).toBe(false);
    expect(isListed(at("2024-06-01", 49))).toBe(false);
    expect(isListed(at("2024-06-01", 50))).toBe(true);
    expect(isListed(at("2020-01-01", 50))).toBe(true);
    expect(isListed(at("2019-12-31", 99))).toBe(false);
    expect(isListed(at("2019-12-31", 100))).toBe(true);
    expect(isListed(at("2000-06-01", 99))).toBe(false);
    expect(isListed(at("2000-06-01", 99, 5000))).toBe(true);
    expect(isListed(at("2000-06-01", 99, 4999))).toBe(false);
    // the new-release bar didn't change
    expect(isListed(at("2026-02-06", 9, 500))).toBe(true);
  });
  it("still needs availability, non-adult, 60+ minutes", () => {
    expect(isListed({ ...at("2010-01-01", 5000), isAvailable: false })).toBe(false);
    expect(isListed({ ...at("2010-01-01", 5000), adult: true })).toBe(false);
    expect(isListed({ ...at("2010-01-01", 5000), runtime: 40 })).toBe(false);
  });
  it("details are re-checked by era: daily / every 3 days / weekly", () => {
    expect(detailsEveryDays("2026-03-01")).toBe(1);
    expect(detailsEveryDays("2025-01-01")).toBe(1);
    expect(detailsEveryDays("2022-05-05")).toBe(3);
    expect(detailsEveryDays("2005-05-05")).toBe(7);
    expect(detailsEveryDays("1980-01-01")).toBe(7); // not listed, but still available: cheap
    expect(detailsEveryDays(null)).toBe(7);
  });
  it("detailsDue: new releases every cycle; older ones only once their interval has passed", () => {
    const now = Date.parse("2026-11-23T09:00:00Z");
    const ago = (h: number) => new Date(now - h * 3_600_000);
    expect(detailsDue("2026-03-01", ago(1), now)).toBe(true);
    expect(detailsDue("2022-03-01", ago(30), now)).toBe(false); // 3-day era, fetched yesterday
    expect(detailsDue("2022-03-01", ago(67), now)).toBe(true); // 3 days minus the 6 h slack
    expect(detailsDue("2005-03-01", ago(24 * 6), now)).toBe(false);
    expect(detailsDue("2005-03-01", ago(24 * 7 - 5), now)).toBe(true);
    expect(detailsDue("2005-03-01", null, now)).toBe(true); // never fetched
  });
});

describe("home date of an old film that reached a service years later", () => {
  // Jurassic World (2015): TMDB lists its Peacock arrival as a "digital" date in 2026.
  const jw = { usTheatricalDate: "2015-06-12", usDigitalDate: "2026-11-01", usPhysicalDate: null, firstSeenAvailable: "2026-11-23", trackingStarted: "2026-11-01" };
  it("ignores a digital / physical / MDBList date more than three years after the first US release", () => {
    expect(homeReleaseDate(jw)).toBe("2015-06-12");
    expect(homeReleaseDate({ ...jw, usDigitalDate: null, usPhysicalDate: "2019-01-01" })).toBe("2015-06-12");
    expect(homeReleaseDate({ ...jw, usDigitalDate: null, mdblistDigitalDate: "2026-11-01" })).toBe("2015-06-12");
  });
  it("keeps the real early home dates (and the theatrical date as the fallback)", () => {
    expect(homeReleaseDate({ ...jw, usPhysicalDate: "2015-10-20" })).toBe("2015-10-20");
    expect(homeReleaseDate({ ...jw, usDigitalDate: "2015-09-01", usPhysicalDate: "2015-10-20" })).toBe("2015-09-01");
    expect(homeReleaseDate({ ...jw, usDigitalDate: "2018-06-01" })).toBe("2018-06-01"); // within three years: a slow release is still its release
  });
  it("a theatrical re-release years after the first (physical / digital) release doesn't pull the home date forward", () => {
    // Sholay: DVD 2002, theaters again 2025. Hamilton: streaming 2020, theaters 2025.
    expect(homeReleaseDate({ usTheatricalDate: "2025-12-12", usDigitalDate: null, usPhysicalDate: "2002-06-25", firstSeenAvailable: "2026-11-23", trackingStarted: "2026-11-01" })).toBe("2002-06-25");
    expect(homeReleaseDate({ usTheatricalDate: "2025-09-05", usDigitalDate: "2020-07-03", usPhysicalDate: "2026-06-16", firstSeenAvailable: "2026-11-23", trackingStarted: "2026-11-01" })).toBe("2020-07-03");
    // a normal theatrical → digital gap is untouched
    expect(homeReleaseDate({ usTheatricalDate: "2026-02-06", usDigitalDate: "2026-03-20", usPhysicalDate: null, firstSeenAvailable: null })).toBe("2026-03-20");
  });
  it("a film whose first US release IS its digital date keeps it; new releases are unaffected", () => {
    expect(homeReleaseDate({ ...jw, usTheatricalDate: null, usDigitalDate: "2015-09-01" })).toBe("2015-09-01");
    expect(homeReleaseDate({ ...jw, usTheatricalDate: "2025-02-01", usDigitalDate: "2026-03-01", firstSeenAvailable: "2026-11-23" })).toBe("2026-03-01");
  });
});

describe("home date of an old film we only just met", () => {
  const base = { usTheatricalDate: "2010-07-16", usDigitalDate: null, usPhysicalDate: null, firstSeenAvailable: "2026-11-25", trackingStarted: "2026-11-23" };
  it("is its real old date, not the day we first saw it", () => {
    expect(homeReleaseDate(base)).toBe("2010-07-16");
    expect(homeReleaseDate({ ...base, usPhysicalDate: "2010-12-07" })).toBe("2010-12-07");
    expect(homeReleaseDate({ ...base, usDigitalDate: "2011-02-01", usPhysicalDate: "2010-12-07" })).toBe("2010-12-07");
  });
  it("a recent film first seen soon after release still uses the day we saw it (unchanged)", () => {
    expect(homeReleaseDate({ ...base, usTheatricalDate: "2026-11-01" })).toBe("2026-11-25");
    expect(homeReleaseDate({ ...base, usTheatricalDate: "2026-02-01", firstSeenAvailable: "2026-11-25" })).toBe("2026-11-25"); // 298 days: within a year
  });
  it("a film that took over a year to reach a service doesn't become 'new' when it does", () => {
    expect(homeReleaseDate({ ...base, usTheatricalDate: "2025-02-01", firstSeenAvailable: "2026-11-25" })).toBe("2025-02-01");
  });
});
