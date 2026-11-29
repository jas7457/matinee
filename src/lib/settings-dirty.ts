/**
 * Dirty state of a Settings form: the page's current values against the last saved ones. Compares VALUES (so changing something and
 * changing it back is clean again), not "was touched". Lists of strings (services, languages) are sets: order doesn't matter.
 */
export function sameSettings(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    if (a.every((x) => typeof x === "string") && b.every((x) => typeof x === "string")) {
      const [x, y] = [[...a].sort(), [...b].sort()];
      return x.every((s, i) => s === y[i]);
    }
    return a.every((x, i) => sameSettings(x, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const [ka, kb] = [Object.keys(a), Object.keys(b)];
    return ka.length === kb.length && ka.every((k) => k in b && sameSettings((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
}

export const isSettingsDirty = (current: unknown, saved: unknown) => !sameSettings(current, saved);

let leaveGuard: (() => boolean) | null = null;

/**
 * The page's "are you sure you want to leave?" check, registered by `useSettingsSave` while a form has unsaved edits (null otherwise).
 * Navigation that does NOT go through a link click (the installed app's ‹ Back, Enter in the header search: both use the router) calls
 * `confirmLeave()` first and stops when it says no. The guard asks the person and returns their answer.
 */
export function setLeaveGuard(fn: (() => boolean) | null): void {
  leaveGuard = fn;
}

/**
 * The guard `useSettingsSave` registers: only asks while the form is on screen (on a phone `/settings` keeps the Account form mounted but
 * hidden behind the list; nobody can be asked about edits they can't see). `ask` shows the confirm and returns the answer.
 */
export function makeLeaveGuard(isShown: () => boolean, ask: () => boolean): () => boolean {
  return () => !isShown() || ask();
}

/** Is this element rendered (not under `display: none`)? Unlike `offsetParent`, also right for fixed / sticky elements. A missing element counts as shown (fail safe: ask). */
export function isRendered(el: { getClientRects(): ArrayLike<unknown> } | null | undefined): boolean {
  return !el || el.getClientRects().length > 0;
}

/** May we leave the page now? True when nothing is held back, else whatever the person answered. */
export function confirmLeave(): boolean {
  return leaveGuard ? leaveGuard() : true;
}

/**
 * Should a click on a link be held back with "Discard changes?" while a form has unsaved edits? Only plain left-clicks that would leave
 * this page inside the app: not modified clicks (new tab / window), `target`, downloads, hash-only or same-page links, other origins.
 */
export function leavesPageOnClick(
  link: { href: string; target?: string | null; download?: boolean },
  /**
   * `defaultPrevented` only helps a listener that runs AFTER the page's own handlers (bubble phase). The settings guard has to run first
   * (capture phase on `document`, before Next's `<Link>` starts the navigation), where nothing has had a chance to prevent the click yet,
   * so there it is always false: a link whose own handler cancels the click (a menu item that opens a dialog instead) would still be asked about.
   * Accepted: it is rare on these pages, and the cost is one extra "Discard changes?".
   */
  click: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented?: boolean },
  here: { origin: string; pathname: string; search: string },
): boolean {
  if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false;
  if (link.download || (link.target && link.target !== "_self")) return false;
  let u: URL;
  try {
    u = new URL(link.href, here.origin + here.pathname + here.search);
  } catch {
    return false;
  }
  if (u.origin !== here.origin) return false;
  return !(u.pathname === here.pathname && u.search === here.search);
}
