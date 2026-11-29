/**
 * The installed app (home-screen PWA on iPhone / iPad) has no browser back button and no edge-swipe back, so detail pages get a ‹ Back
 * button in the header (only in standalone mode; see components/nav/back-button.tsx). Pure helpers here.
 */

/** Tab roots: you switch between these with the tabs, so they get no Back. */
const ROOTS = new Set(["/", "/theaters", "/tv", "/library", "/search"]);

export function showsBack(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  return !ROOTS.has(p);
}

/** Where Back goes when there's no in-app history (opened from a notification or a shared link): the page's natural parent. */
export function fallbackFor(pathname: string): string {
  if (/^\/tv\/\d+/.test(pathname)) return "/tv";
  if (/^\/(l|lists)\//.test(pathname)) return "/library#lists";
  if (/^\/settings\/.+/.test(pathname)) return "/settings"; // a settings page goes back to the list (phones) / Account (desktop)
  if (/^\/(notifications|settings|friends)(\/|$)/.test(pathname) || pathname.startsWith("/library/")) return "/library";
  return "/";
}

/** What `performBack` needs from the window (all of it real on a browser; faked in tests). */
export type BackWindow = {
  navigation?: { canGoBack?: boolean };
  location: { href: string; pathname: string };
  addEventListener(type: "popstate" | "pagehide", l: () => void): void;
  removeEventListener(type: "popstate" | "pagehide", l: () => void): void;
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
};
export type BackRouter = { back(): void; replace(href: string): void };

/** Only used when the Navigation API is missing: how long to wait for a popstate before deciding Back did nothing. */
export const BACK_WAIT_MS = 1500;

/**
 * The ‹ Back tap, with nowhere-to-go handled. Decide BEFORE navigating when the browser can tell us (Navigation API:
 * `navigation.canGoBack`): false → reset the stale depth and open the page's parent; true → `router.back()`. Without that API we go
 * back and watch: a timer (long, because a slow phone's popstate can be late) that is cancelled by a popstate, `pagehide` (a
 * cross-document back is leaving) or the URL having changed; only if none of those happened is the depth reset and the parent opened.
 */
export function performBack(pathname: string, router: BackRouter, win: BackWindow, resetDepth: () => void): void {
  const parent = (here: string) => {
    resetDepth();
    if (showsBack(here)) router.replace(fallbackFor(here));
  };
  const can = win.navigation?.canGoBack;
  if (typeof can === "boolean") {
    if (can) router.back();
    else parent(pathname);
    return;
  }
  const startHref = win.location.href;
  let timer = 0;
  const done = () => {
    win.clearTimeout(timer);
    win.removeEventListener("popstate", done);
    win.removeEventListener("pagehide", done);
  };
  win.addEventListener("popstate", done);
  win.addEventListener("pagehide", done);
  router.back();
  timer = win.setTimeout(() => {
    done();
    if (win.location.href !== startHref) return; // it did move (a late or unannounced entry change)
    parent(win.location.pathname);
  }, BACK_WAIT_MS);
}
