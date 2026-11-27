/**
 * The "link lab" (/debug/pwa): a diagnostic page for the installed iPhone app, where every navigation to another website that has no native
 * app failed ("Safari cannot open the page because the address is invalid"). Pure data + helpers here so they are tested without a browser
 * (link-lab.test.ts); the page is src/components/pwa/link-lab.tsx. Nothing here is secret and nothing reads user data.
 */

/** A website with no iPhone app that claims it (no universal link), so the navigation can't be answered by an app. */
export const LAB_SITE = "https://example.com/";
/** Tier ("Playlist Party"), the owner's other home-screen app that DOES work on the same phone: another *.vercel.app site. */
export const TIER_URL = "https://music-tier.vercel.app/";
/** An in-scope URL that answers 302 → LAB_SITE (src/app/debug/pwa/go/route.ts): the shape of /auth/start/google. */
export const LAB_REDIRECT_PATH = "/debug/pwa/go";

export type LabMethod = "a" | "a-blank" | "a-blank-noopener" | "location-href" | "location-assign" | "window-open" | "form-get" | "a-redirect" | "location-href-redirect" | "a-x-safari";

export type LabTest = {
  id: number;
  /** "method": same site (example.com), different way of navigating. "site": the same plain link, different destination. */
  group: "method" | "site";
  method: LabMethod;
  label: string;
  /** What the code does, in the page's small print. */
  how: string;
  url: string;
};

export const LAB_TESTS: LabTest[] = [
  { id: 1, group: "method", method: "a", label: "Plain link", how: `<a href>`, url: LAB_SITE },
  { id: 2, group: "method", method: "a-blank", label: "New-tab link", how: `<a target="_blank">`, url: LAB_SITE },
  { id: 3, group: "method", method: "a-blank-noopener", label: "New-tab link, noopener", how: `<a target="_blank" rel="noopener">`, url: LAB_SITE },
  { id: 4, group: "method", method: "location-href", label: "location.href on tap", how: `location.href = url (what Tier's Spotify login does)`, url: LAB_SITE },
  { id: 5, group: "method", method: "location-assign", label: "location.assign on tap", how: `location.assign(url)`, url: LAB_SITE },
  { id: 6, group: "method", method: "window-open", label: "window.open on tap", how: `window.open(url)`, url: LAB_SITE },
  { id: 7, group: "method", method: "form-get", label: "Form GET", how: `<form method="get" action=url>`, url: LAB_SITE },
  { id: 8, group: "method", method: "a-redirect", label: "Our page that redirects out", how: `<a href="/debug/pwa/go"> → 302 (like /auth/start/google)`, url: LAB_REDIRECT_PATH },
  { id: 9, group: "method", method: "location-href-redirect", label: "location.href to our redirecting page", how: `location.href = "/debug/pwa/go" on tap (Tier's login shape, but via our 302)`, url: LAB_REDIRECT_PATH },
  { id: 10, group: "method", method: "a-x-safari", label: "Safari handoff link", how: `<a href="x-safari-https://…"> (opens Safari itself)`, url: `x-safari-${LAB_SITE}` },
  { id: 11, group: "site", method: "a", label: "themoviedb.org", how: "plain link, no TMDB app", url: "https://www.themoviedb.org/" },
  { id: 12, group: "site", method: "a", label: "accounts.google.com", how: "plain link, the Google sign-in host", url: "https://accounts.google.com/" },
  { id: 13, group: "site", method: "a", label: "Tier (music-tier.vercel.app)", how: "plain link to your other app's own site", url: TIER_URL },
  { id: 14, group: "site", method: "a", label: "imdb.com", how: "plain link; the IMDb app claims it (worked before)", url: "https://www.imdb.com/" },
];

/** A readable iOS version: the UA's "iPhone OS 18_6" is frozen at 18.x on newer systems, so also report Safari's own "Version/26.x". */
export function iosVersions(ua: string): { osInUa: string | null; safari: string | null } {
  const os = /(?:iPhone )?OS (\d+)[_.](\d+)(?:[_.](\d+))?/.exec(ua);
  const safari = /Version\/(\d+(?:\.\d+)*)/.exec(ua);
  return { osInUa: os ? [os[1], os[2], os[3]].filter(Boolean).join(".") : null, safari: safari ? safari[1] : null };
}

/** Which `display-mode` media queries match, e.g. ["standalone"]. `match` is `(q) => matchMedia(q).matches`. */
export function matchingDisplayModes(match: (query: string) => boolean): string[] {
  return (["fullscreen", "standalone", "minimal-ui", "browser"] as const).filter((m) => match(`(display-mode: ${m})`));
}

export type LabLogEntry = { t: number; msg: string };
/** Keep the newest `max` entries (the log is persisted in localStorage so it survives the page being navigated away from). */
export function pushLog(log: LabLogEntry[], msg: string, now = Date.now(), max = 40): LabLogEntry[] {
  return [...log, { t: now, msg }].slice(-max);
}
export function parseLog(raw: string | null): LabLogEntry[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(v)) return [];
    return v.filter((e): e is LabLogEntry => !!e && typeof e === "object" && typeof (e as LabLogEntry).t === "number" && typeof (e as LabLogEntry).msg === "string").slice(-40);
  } catch {
    return [];
  }
}
export function formatClock(t: number): string {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}
