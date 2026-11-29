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
const here = (h: History) => stampOf(h.state) ?? depth;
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
    const d = here(h) + 1;
    push(withStamp(state, d), unused, url);
    set(d);
  };
  h.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
    const d = here(h);
    replace(withStamp(state, d), unused, url);
    set(d);
  };
  // The entry we landed on (history.state is already its state here, whoever replaced it meanwhile).
  w.addEventListener("popstate", () => set(stampOf(h.state) ?? 0));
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
