/**
 * The "link lab" (/debug/pwa): a diagnostic page for the installed iPhone app, where every navigation to another website that has no native
 * app failed ("Safari cannot open the page because the address is invalid"). Pure data + helpers here so they are tested without a browser
 * (link-lab.test.ts); the page is src/components/pwa/link-lab.tsx. Nothing here is secret and nothing reads user data.
 */

/** The destination of almost every test: a real, working site with no iPhone app that claims it (TMDB). v1 used example.com, which fails on the owner's phone for its own reasons. */
export const LAB_TARGET = "https://www.themoviedb.org/";
/** Tier ("Playlist Party"), the owner's other home-screen app that DOES work on the same phone: another *.vercel.app site. */
export const TIER_URL = "https://music-tier.vercel.app/";
/** An in-scope URL that answers 302 → LAB_TARGET (src/app/debug/pwa/go/route.ts): the shape of /auth/start/google. */
export const LAB_REDIRECT_PATH = "/debug/pwa/go";
/** The exact Letterboxd link the movie page renders (src/components/movie-detail/cards.tsx), to a real film. */
export const LETTERBOXD_URL = "https://letterboxd.com/tmdb/1368337/";

export type LabMethod =
  | "a" // <a href>
  | "a-blank" // <a target="_blank">
  | "a-blank-noopener-noreferrer" // <a target="_blank" rel="noopener noreferrer">: the movie page's markup
  | "a-noopener-noreferrer" // <a rel="noopener noreferrer">: the same without target
  | "location-href"
  | "window-open"
  | "a-redirect" // an in-scope link that 302s out
  | "real-sign-in" // the real <SignInButtons> component
  | "a-oauth" // a direct link to a full Google authorize URL
  | "a-x-safari";

export type LabTest = {
  /** A letter, so the owner can reply "A S, C E, J B". */
  id: string;
  method: LabMethod;
  label: string;
  /** What the code does, in the page's small print. */
  how: string;
  url: string;
};

export const LAB_TESTS: LabTest[] = [
  { id: "A", method: "a", label: "Plain link to TMDB", how: "<a href> (known good)", url: LAB_TARGET },
  { id: "B", method: "a-blank", label: "New-tab link", how: `<a target="_blank">`, url: LAB_TARGET },
  { id: "C", method: "a-blank-noopener-noreferrer", label: "New-tab link, noopener noreferrer", how: `<a target="_blank" rel="noopener noreferrer"> (exactly the movie page's TMDB link)`, url: LAB_TARGET },
  { id: "D", method: "a-noopener-noreferrer", label: "Link with rel only", how: `<a rel="noopener noreferrer"> (no target)`, url: LAB_TARGET },
  { id: "E", method: "location-href", label: "location.href on tap", how: "location.href = url (Tier's login shape)", url: LAB_TARGET },
  { id: "F", method: "window-open", label: "window.open on tap", how: "window.open(url)", url: LAB_TARGET },
  { id: "G", method: "a-redirect", label: "Our page that redirects to TMDB", how: `<a href="/debug/pwa/go"> → 302 (shape of /auth/start/google)`, url: LAB_REDIRECT_PATH },
  { id: "H", method: "real-sign-in", label: "The real Google sign-in button", how: "the sign-in page's own button, to /auth/start/google → 302 → Google (it signs you in)", url: "/auth/start/google?next=%2Fdebug%2Fpwa" },
  { id: "I", method: "a-oauth", label: "Direct link to a Google sign-in URL", how: "<a href> straight to accounts.google.com/o/oauth2/v2/auth?… (stops at Google; sign-in would not complete)", url: "" },
  { id: "J", method: "a-x-safari", label: "Safari handoff link", how: `<a href="x-safari-https://…"> (asks Safari itself)`, url: `x-safari-${LAB_TARGET}` },
  { id: "K", method: "a-blank-noopener-noreferrer", label: "Letterboxd, as on the movie page", how: `<a target="_blank" rel="noopener noreferrer"> to letterboxd.com`, url: LETTERBOXD_URL },
  { id: "L", method: "a", label: "IMDb (control)", how: "plain link; the IMDb app claims it (worked before)", url: "https://www.imdb.com/" },
];

/**
 * A Google authorize URL shaped like Better Auth's (client id, redirect_uri = our callback, openid email profile, state, PKCE challenge) but with a fixed
 * dummy state and challenge: it only opens Google's page (test I). Public values only (the client id appears in every sign-in URL); no secret, no DB.
 * Returns null when Google sign-in isn't configured.
 */
export function demoAuthorizeUrl(clientId: string | undefined, origin: string): string | null {
  if (!clientId) return null;
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("state", "linklab0123456789linklab0123456789ab");
  u.searchParams.set("scope", "email profile openid");
  u.searchParams.set("redirect_uri", `${origin}/api/auth/callback/google`);
  u.searchParams.set("prompt", "select_account");
  u.searchParams.set("code_challenge", "linklab0123456789linklab0123456789linklab01234");
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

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
