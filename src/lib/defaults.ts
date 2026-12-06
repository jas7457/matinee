/**
 * Defaults vs. URL for the home page filters. Pure (no I/O), shared by server and browser.
 *
 *   effective filters = built-in defaults  <  my defaults (profile if signed in, else the prefs cookie)  <  the URL
 *
 * "My defaults" are never copied into the URL: the URL only holds what the visitor explicitly changed on the page (and only
 * when that differs from their defaults), so a link you share carries your changes, not your settings.
 */
import { BUILTIN_RELEASED, DEFAULT_THRESHOLDS, FILTER_KEYS, formatReleased, parseReleased, sameReleased, type RawParams } from "./movie-filters";
import { stripScoreParams } from "./hide-ratings";
import { PREF_KEYS, type Prefs } from "./prefs";

type PrefKey = (typeof PREF_KEYS)[number];

/** The built-in value of each default-able filter, as it appears in a URL / Prefs. */
export const BUILTIN_PREFS: Record<PrefKey, string> = {
  services: "",
  lang: "en",
  released: BUILTIN_RELEASED,
  critics: String(DEFAULT_THRESHOLDS.minCritics),
  audience: String(DEFAULT_THRESHOLDS.minAudience),
  votes: String(DEFAULT_THRESHOLDS.minVotes),
};

const isPrefKey = (k: string): k is PrefKey => (PREF_KEYS as readonly string[]).includes(k);

/** The columns of `user_settings` that hold the defaults. */
export type ProfilePrefs = {
  services: string[] | null;
  languages: string[] | null;
  /** Default "Released" range ("2025-", "2000-2010"); null = built-in. */
  released?: string | null;
  minCritics: number | null;
  minAudience: number | null;
  minVotes: number | null;
};

export function profileIsEmpty(p: ProfilePrefs | null | undefined): boolean {
  return !p || (p.services === null && p.languages === null && !p.released && p.minCritics === null && p.minAudience === null && p.minVotes === null);
}

/** A profile as the same `Prefs` shape the cookie uses. Unset columns are left out (= built-in). */
export function profileToPrefs(p: ProfilePrefs): Prefs {
  const out: Prefs = {};
  if (p.services?.length) out.services = p.services.join(",");
  if (p.languages) out.lang = p.languages.length ? p.languages.join(",") : "all";
  if (p.released) out.released = p.released;
  if (p.minCritics !== null) out.critics = String(p.minCritics);
  if (p.minAudience !== null) out.audience = String(p.minAudience);
  if (p.minVotes !== null) out.votes = String(p.minVotes);
  return out;
}

const num = (s: string | undefined) => (s !== undefined && s !== "" && Number.isFinite(Number(s)) ? Math.max(0, Math.round(Number(s))) : null);

/** Cookie prefs → profile columns (used once, when a signed-in user has no profile yet). */
export function prefsToProfile(prefs: Prefs): ProfilePrefs {
  return {
    services: prefs.services ? prefs.services.split(",").filter(Boolean) : null,
    languages: prefs.lang ? (prefs.lang === "all" ? [] : prefs.lang.split(",").filter(Boolean)) : null,
    released: prefs.released && !sameReleased(prefs.released, BUILTIN_RELEASED) ? formatReleased(parseReleased(prefs.released)) : null,
    minCritics: num(prefs.critics),
    minAudience: num(prefs.audience),
    minVotes: num(prefs.votes),
  };
}

/** Profile → cookie prefs → nothing. The profile wins as soon as it has anything in it. */
export function resolveDefaults(profile: ProfilePrefs | null | undefined, cookie: Prefs): Prefs {
  return profileIsEmpty(profile) ? cookie : profileToPrefs(profile!);
}

/**
 * `searchParams` as plain strings (first value of each). `hideRatings` (the signed-in user's spoiler-free setting): score filters and
 * score sorts in the URL are left out, so the page neither applies them nor shows a Reset for them.
 */
export function flattenParams(raw: RawParams, hideRatings = false): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s !== undefined) out[k] = s;
  }
  return stripScoreParams(out, hideRatings, { keepMinimums: true });
}

/** What the page filters by: my defaults, overridden by whatever the URL says. */
export function effectiveParams(defaults: Prefs, url: Record<string, string>): Record<string, string> {
  return { ...defaults, ...url };
}

const sameCsv = (a: string, b: string) => [...new Set(a.split(",").filter(Boolean))].sort().join(",") === [...new Set(b.split(",").filter(Boolean))].sort().join(",");

/** `value` is what `defaults` (or the built-in default) already give for this filter. */
export function isDefaultValue(key: string, value: string, defaults: Prefs): boolean {
  if (isPrefKey(key)) {
    const def = defaults[key] ?? BUILTIN_PREFS[key];
    if (key === "released") return sameReleased(value, def);
    return key === "services" || key === "lang" ? sameCsv(value, def) : Number(value) === Number(def);
  }
  if (key === "sort") return value === "newest";
  if (key === "when") return value !== "soon";
  return value === "";
}

/** The URL entries that actually change something (drops ones equal to the defaults, e.g. from an old shared link). */
export function explicitParams(url: Record<string, string>, defaults: Prefs): Record<string, string> {
  // Only filter keys count: an unrelated param (?utm_source=…, ?v=…) is not "a change" and must not show Reset.
  return Object.fromEntries(Object.entries(url).filter(([k, v]) => (FILTER_KEYS as readonly string[]).includes(k) && !isDefaultValue(k, v, defaults)));
}

/**
 * The URL after the visitor changes filters. `changes[key] = null` clears it (for services: "none", even when the defaults
 * have some; for other keys: back to the default). A value equal to the default is removed from the URL instead of written.
 * Never copies defaults into the URL.
 */
export function applyChanges(url: Record<string, string>, defaults: Prefs, changes: Record<string, string | null>): Record<string, string> {
  const next = { ...url };
  for (const [key, change] of Object.entries(changes)) {
    // Clearing services means "no service filter", which must be written down when the defaults have services.
    const v = key === "services" && change === null ? "" : change;
    if (v === null || (v === "" && key !== "services")) delete next[key];
    else if (isDefaultValue(key, v, defaults)) delete next[key];
    else next[key] = v;
  }
  return next;
}

/** The pref keys of the effective params, as prefs to save ("Save as my defaults"): built-in values are left out. */
export function prefsFromParams(params: Record<string, string>): Prefs {
  const out: Prefs = {};
  for (const k of PREF_KEYS) {
    const v = params[k];
    if (v === undefined || isDefaultValue(k, v, {})) continue;
    out[k] = v;
  }
  return out;
}
