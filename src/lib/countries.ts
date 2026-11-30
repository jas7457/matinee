/**
 * The countries Matinee knows about (docs/country-plan.md). Everything per-country (availability, release dates, theaters, "coming soon")
 * is keyed by one of these codes; adding a country is one entry here plus a bootstrap run (`pnpm sync:country-bootstrap XX`).
 *
 *  - `sync`: the daily jobs collect this country's data.
 *  - `selectable`: people can pick it (Settings → Browsing, the footer control). Turned on after the data has been checked.
 *
 * Pure (no I/O): safe in server and client code.
 */
export const COUNTRIES = {
  US: { name: "United States", short: "the US", adjective: "US", tz: "America/New_York", tmdb: "US", sa: "us", sync: true, selectable: true },
  CA: { name: "Canada", short: "Canada", adjective: "Canadian", tz: "America/Toronto", tmdb: "CA", sa: "ca", sync: false, selectable: false },
} as const satisfies Record<string, CountryDef>;

export interface CountryDef {
  name: string;
  /** "Not streaming in {short}". */
  short: string;
  /** "{adjective} date". */
  adjective: string;
  /** IANA zone whose calendar day is "today" for this country's release dates. */
  tz: string;
  /** TMDB `region` / `watch_region` / `iso_3166_1`. */
  tmdb: string;
  /** Streaming Availability API `country`. */
  sa: string;
  sync: boolean;
  selectable: boolean;
}

export type CountryCode = keyof typeof COUNTRIES;
/** Dates and the "is it a fallback?" rule are measured against this country (§4.2 of the plan), and it is everybody's default. */
export const REFERENCE_COUNTRY: CountryCode = "US";
export const DEFAULT_COUNTRY: CountryCode = "US";
export const COUNTRY_COOKIE = "matinee_country";

const def = (c: CountryCode): CountryDef => COUNTRIES[c];

export const allCountries = (): CountryCode[] => Object.keys(COUNTRIES) as CountryCode[];
/** Countries the daily jobs collect. */
export const syncCountries = (): CountryCode[] => allCountries().filter((c) => def(c).sync);
/** Countries people may choose. */
export const selectableCountries = (): CountryCode[] => allCountries().filter((c) => def(c).selectable);

/** Anything that isn't a known country code (case-insensitive) is null. */
export function parseCountry(v: unknown): CountryCode | null {
  if (typeof v !== "string") return null;
  const up = v.trim().toUpperCase();
  return Object.hasOwn(COUNTRIES, up) ? (up as CountryCode) : null;
}

/** A choice somebody made (profile or cookie) → the country to use: it must be known and selectable, else the default. */
export function effectiveCountry(v: unknown): CountryCode {
  const c = parseCountry(v);
  return c && def(c).selectable ? c : DEFAULT_COUNTRY;
}

export const countryName = (c: CountryCode) => def(c).name;
/** "the US" / "Canada": for "Not streaming in …". */
export const countryShort = (c: CountryCode) => def(c).short;
export const countryTz = (c: CountryCode) => def(c).tz;
export const tmdbRegion = (c: CountryCode) => def(c).tmdb;

/** Today in the country's own time zone, "YYYY-MM-DD". */
export function todayIn(c: CountryCode, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: def(c).tz }).format(now);
}
