/**
 * How many in-app pages are behind the current one, for the installed app's ‹ Back (it has no browser back button).
 *
 * Next.js navigates with history.pushState / replaceState; we wrap both once and stamp our own depth onto each history entry's state
 * (`__mtDepth`, merged into Next's own object, nothing of Next's is touched): push = depth + 1, replace = same depth. Going back or
 * forward (popstate) reads the stamp from the entry you landed on, so the count is right after any mix of pushes, filter changes
 * (replaces), Back taps and reloads. Depth 0 = the first page of this launch: nothing to go back to.
 *
 * The entry's own stamp is the truth, never the module's variable: Next's popstate listener is registered before ours and (React flushes
 * transitions started in popstate synchronously) calls replaceState for the entry we just landed on BEFORE our listener has run. A
 * replace that stamped the variable (still the depth of the page we left) wrote e.g. 1 onto the launch entry, so the launch page then
 * read depth 1: a ‹ Back that had nowhere to go. So push stamps `current entry's stamp + 1`, replace keeps `current entry's stamp`.
 *
 * An entry with NO stamp is one the browser made without going through pushState (a plain `<a href="#series">` pushes an entry with
 * `state: null` and fires popstate): it is a new page on top of the one we left, so it is stamped `depth + 1` (never reset to 0). A
 * restored stamp is clamped to what the browser can actually go back through (`navigation.currentEntry.index`, else `history.length - 1`).
 * popstate, hashchange and pageshow (bfcache) all re-read the entry we are on.
 */
const KEY = "__mtDepth";
type Listener = () => void;
const listeners = new Set<Listener>();
let depth = 0;
let installed = false;
let replaceStamp: ((d: number) => void) | null = null;

const stampOf = (state: unknown): number | null => {
  const v = state && typeof state === "object" ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
};
const withStamp = (state: unknown, d: number) => ({ ...(state && typeof state === "object" ? (state as object) : {}), [KEY]: d });
/** An unstamped entry is a native one on top of the page we left (see the header). */
const here = (h: History) => stampOf(h.state) ?? depth + 1;
type NavApiWindow = Window & { navigation?: { currentEntry?: { index?: number } | null } };
/** The deepest this entry can be: the browser's own entry index (Navigation API) or the history length. */
const maxDepth = (h: History, w: Window): number => {
  const idx = (w as NavApiWindow).navigation?.currentEntry?.index;
  if (typeof idx === "number" && idx >= 0) return idx;
  return typeof h.length === "number" && h.length >= 1 ? h.length - 1 : Infinity;
};
const set = (d: number) => {
  if (d === depth) return;
  depth = d;
  for (const l of listeners) l();
};

/** Wraps history once (call on the client). Safe to call repeatedly. */
export function installNavDepth(h: History = window.history, w: Window = window): void {
  if (installed) return;
  installed = true;
  const push = h.pushState.bind(h);
  const replace = h.replaceState.bind(h);
  /** Reads the entry we are on (history.state is already its state, whoever replaced it meanwhile), clamps it and re-stamps it if needed. */
  const index = () => (w as NavApiWindow).navigation?.currentEntry?.index;
  let lastIndex = index();
  const sync = () => {
    const stamp = stampOf(h.state);
    // An unstamped entry is a new page on top (depth + 1) unless the Navigation API says we moved BACK onto it (an entry from before
    // we were installed): then it is as far back as the index moved.
    const idx = index();
    const step = typeof idx === "number" && typeof lastIndex === "number" && idx < lastIndex ? idx - lastIndex : 1;
    lastIndex = idx;
    const d = Math.max(0, Math.min(stamp ?? depth + step, maxDepth(h, w)));
    if (stamp !== d) replace(withStamp(h.state, d), ""); // keeps whatever state and URL are there
    set(d);
  };
  // The entry we started on: nothing is behind it unless it was restored with a stamp.
  depth = 0;
  const first = stampOf(h.state);
  const d0 = Math.max(0, Math.min(first ?? 0, maxDepth(h, w)));
  if (first !== d0) replace(withStamp(h.state, d0), "");
  set(d0);
  h.pushState = (state: unknown, unused: string, url?: string | URL | null) => {
    const d = here(h) + 1;
    push(withStamp(state, d), unused, url);
    lastIndex = index();
    set(d);
  };
  h.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
    const d = here(h);
    replace(withStamp(state, d), unused, url);
    set(d);
  };
  w.addEventListener("popstate", sync);
  w.addEventListener("hashchange", sync); // engines that change entry on a #link without popstate
  w.addEventListener("pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted) sync(); // bfcache restore only (every load fires pageshow)
  });
  replaceStamp = (d: number) => {
    replace(withStamp(h.state, d), "");
    set(d);
  };
}

/** Back did nothing (no history entry behind this one, e.g. the launch page's entry was restored with a stale stamp): make this entry depth 0. */
export function resetNavDepth(): void {
  replaceStamp?.(0);
}

export const navDepth = () => depth;
export function subscribeNavDepth(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Tests only. */
export function resetNavDepthForTests() {
  installed = false;
  replaceStamp = null;
  depth = 0;
  listeners.clear();
}
