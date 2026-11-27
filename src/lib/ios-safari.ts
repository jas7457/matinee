/**
 * Installed iPhone app: opening things in Safari. Pure helpers (the DOM wiring is `ExternalLinks` and the sign-in screen).
 *
 * Why: in a Home Screen web app iOS hands every navigation outside the manifest scope (Google, IMDb, Netflix …) to the system, and for someone whose
 * DEFAULT BROWSER IS NOT SAFARI (e.g. Chrome) that handoff ends in "Safari cannot open the page because the address is invalid". `x-safari-https://…`
 * (iOS 17+) asks for Safari itself regardless of the default browser, so inside the installed iOS app we send out-of-scope links through it.
 * iOS < 17 doesn't know the scheme (it would fail the same way), so there nothing is rewritten. See PLAN.md "PWA & web push".
 */

export type IosEnv = { ua: string; maxTouchPoints: number; standalone: boolean; secure?: boolean };

/** iPhone / iPod, or an iPad (iPadOS reports a "Macintosh" user agent; the touch screen gives it away). */
export function isIosDevice({ ua, maxTouchPoints }: Pick<IosEnv, "ua" | "maxTouchPoints">): boolean {
  return /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && maxTouchPoints > 1);
}

/** The iOS major version from the user agent ("CPU iPhone OS 17_2 like Mac OS X"), or null when it can't be read (iPadOS "Macintosh" agents). */
export function iosMajorVersion(ua: string): number | null {
  const m = /\b(?:iPhone )?OS (\d+)[_.]\d+/.exec(ua);
  return m ? Number(m[1]) : null;
}

/** Running as the installed Home Screen app on iOS / iPadOS (not Safari, not Chrome for iOS, not Android, not a desktop PWA). */
export const isIosStandalone = (env: IosEnv): boolean => env.standalone && isIosDevice(env);

/**
 * Installed iOS app that understands `x-safari-https` (iOS 17+; an unreadable version, i.e. an iPadOS "Macintosh" agent, is assumed to be current).
 * `secure: false` (a plain-http page, only local development) is out: there is no `x-safari-http` scheme (iOS answers "address is invalid").
 */
export function canOpenInSafari(env: IosEnv): boolean {
  if (!isIosStandalone(env) || env.secure === false) return false;
  const major = iosMajorVersion(env.ua);
  return major === null || major >= 17;
}

/** `https://a.b/c?d` → `x-safari-https://a.b/c?d`. Anything else, or an unparsable value, → null (http has no scheme: `x-safari-http` is not registered on iOS 27, verified in the simulator; plain-http links are left alone). */
export function safariUrl(href: string): string | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  return `x-safari-${u.href}`;
}

/** The Safari URL for a clicked link, or null to leave it alone (same origin = in scope, not https, unparsable). `base` is the page's location. */
export function safariUrlForLink(href: string, base: { href: string; origin: string }): string | null {
  let u: URL;
  try {
    u = new URL(href, base.href);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.origin === base.origin) return null;
  return safariUrl(u.href);
}

/** How sign-in starts here: `handoff` = inside the installed iOS 17+ app, through Safari (the app-link code flow); `oauth` = the normal redirect flow everywhere else. */
export const signInPath = (env: IosEnv): "handoff" | "oauth" => (canOpenInSafari(env) ? "handoff" : "oauth");

/** The Safari page that finishes an app sign-in; `code` is the one-time code (the secret that makes it useful never leaves the app). */
export const linkUrl = (origin: string, formattedCode: string) => `${origin}/link?code=${encodeURIComponent(formattedCode)}`;

/** Read the environment of the current page (client only). */
export const currentIosEnv = (): IosEnv => ({
  ua: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints ?? 0,
  secure: window.location.protocol === "https:",
  standalone: window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true,
});
