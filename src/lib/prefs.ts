/**
 * "My services" and the review-count thresholds are remembered in a cookie,
 * so the server can apply them on the first render (no flash of unfiltered results).
 * They apply whenever the URL doesn't set that key itself.
 */
export const PREFS_COOKIE = "matinee_prefs";
export const PREF_KEYS = ["services", "critics", "audience", "votes"] as const;
export type Prefs = Partial<Record<(typeof PREF_KEYS)[number], string>>;

export function parsePrefs(raw: string | undefined): Prefs {
  if (!raw) return {};
  try {
    const v = JSON.parse(decodeURIComponent(raw));
    if (!v || typeof v !== "object") return {};
    const out: Prefs = {};
    for (const k of PREF_KEYS) if (typeof v[k] === "string" && v[k]) out[k] = v[k].slice(0, 500);
    return out;
  } catch {
    return {};
  }
}

/** Browser only: save prefs (empty object clears the cookie). */
export function writePrefs(prefs: Prefs) {
  const clean = Object.fromEntries(Object.entries(prefs).filter(([, v]) => v));
  document.cookie = Object.keys(clean).length
    ? `${PREFS_COOKIE}=${encodeURIComponent(JSON.stringify(clean))}; path=/; max-age=31536000; samesite=lax`
    : `${PREFS_COOKIE}=; path=/; max-age=0; samesite=lax`;
}
