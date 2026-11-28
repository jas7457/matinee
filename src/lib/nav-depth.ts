/**
 * How many in-app pages are behind the current one, for the installed app's ‹ Back (it has no browser back button).
 *
 * Next.js navigates with history.pushState / replaceState; we wrap both once and stamp our own depth onto each history entry's state
 * (`__mtDepth`, merged into Next's own object, nothing of Next's is touched): push = depth + 1, replace = same depth. Going back or
 * forward (popstate) reads the stamp from the entry you landed on, so the count is right after any mix of pushes, filter changes
 * (replaces), Back taps and reloads. Depth 0 = the first page of this launch: nothing to go back to.
 */
const KEY = "__mtDepth";
type Listener = () => void;
const listeners = new Set<Listener>();
let depth = 0;
let installed = false;

const stampOf = (state: unknown): number | null => {
  const v = state && typeof state === "object" ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
};
const withStamp = (state: unknown, d: number) => ({ ...(state && typeof state === "object" ? (state as object) : {}), [KEY]: d });
const set = (d: number) => {
  if (d === depth) return;
  depth = d;
  for (const l of listeners) l();
};

/** Wraps history once (call on the client). Safe to call repeatedly. */
export function installNavDepth(h: History = window.history, w: Window = window): void {
  if (installed) return;
  installed = true;
  set(stampOf(h.state) ?? 0);
  const push = h.pushState.bind(h);
  const replace = h.replaceState.bind(h);
  // Stamp the entry we started on (keeps whatever state is there).
  replace(withStamp(h.state, depth), "");
  h.pushState = (state: unknown, unused: string, url?: string | URL | null) => {
    push(withStamp(state, depth + 1), unused, url);
    set(depth + 1);
  };
  h.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
    replace(withStamp(state, depth), unused, url);
  };
  w.addEventListener("popstate", (e) => set(stampOf(e.state) ?? 0));
}

export const navDepth = () => depth;
export function subscribeNavDepth(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Tests only. */
export function resetNavDepthForTests() {
  installed = false;
  depth = 0;
  listeners.clear();
}
