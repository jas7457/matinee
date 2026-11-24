/**
 * Hover-intent for the preview card, with no DOM or React in it (so it can be tested with fake timers).
 * One panel at a time. Keys are whatever identifies a card (the host uses the card element).
 *
 *  enterCard      → after `prefetchDelay` the data starts loading; after `openDelay` the panel opens
 *                   (`warmDelay` when another panel is already open, so moving along a row feels instant)
 *  leaveCard      → a pending open is cancelled; an open panel closes after `closeDelay` unless the pointer reached the panel
 *  enterPanel / leavePanel → the grace period that lets the pointer cross the gap and click the panel's buttons
 *  pin / unpin    → something launched from the panel (trailer, shelf menu, list picker) is open: stay open
 */
export type HoverIntentOptions = { prefetchDelay: number; openDelay: number; warmDelay: number; closeDelay: number; keyDelay: number };

export const HOVER_DEFAULTS: HoverIntentOptions = { prefetchDelay: 120, openDelay: 450, warmDelay: 150, closeDelay: 250, keyDelay: 600 };

export type HoverCallbacks<K> = { prefetch(key: K): void; open(key: K, via: "pointer" | "keyboard"): void; close(): void };

export function createHoverIntent<K>(cb: HoverCallbacks<K>, opts: Partial<HoverIntentOptions> = {}) {
  const o = { ...HOVER_DEFAULTS, ...opts };
  let openKey: K | null = null;
  let pending: K | null = null;
  let hovered: K | null = null; // the card the pointer is on
  let focused: K | null = null; // the card with keyboard focus
  let overPanel = false;
  let pins = 0;
  let prefetchTimer: ReturnType<typeof setTimeout> | undefined;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const clearPending = () => {
    clearTimeout(prefetchTimer);
    clearTimeout(openTimer);
    pending = null;
  };
  const clearClose = () => clearTimeout(closeTimer);
  const doClose = () => {
    clearPending();
    clearClose();
    // The panel is going away, and with it whatever pointer / focus / menu was keeping it open.
    overPanel = false;
    pins = 0;
    if (openKey !== null) {
      openKey = null;
      cb.close();
    }
  };
  const holdsOpen = () => pins > 0 || overPanel || (openKey !== null && (hovered === openKey || focused === openKey));
  const maybeClose = () => {
    clearClose();
    if (openKey === null || holdsOpen()) return;
    closeTimer = setTimeout(() => {
      if (!holdsOpen()) doClose();
    }, o.closeDelay);
  };

  const begin = (key: K, delay: number, via: "pointer" | "keyboard") => {
    clearClose();
    if (openKey === key) return clearPending();
    clearPending();
    pending = key;
    prefetchTimer = setTimeout(() => cb.prefetch(key), Math.min(o.prefetchDelay, delay));
    openTimer = setTimeout(() => {
      const k = pending;
      pending = null;
      if (k === null) return;
      openKey = k;
      cb.open(k, via);
    }, openKey !== null ? Math.min(o.warmDelay, delay) : delay);
  };

  return {
    enterCard(key: K) {
      hovered = key;
      begin(key, o.openDelay, "pointer");
    },
    leaveCard(key: K) {
      if (hovered === key) hovered = null;
      if (pending === key && focused !== key) clearPending();
      maybeClose();
    },
    focusCard(key: K) {
      focused = key;
      begin(key, o.keyDelay, "keyboard");
    },
    blurCard(key: K) {
      if (focused === key) focused = null;
      if (pending === key && hovered !== key) clearPending();
      maybeClose();
    },
    /** Open now (a key press on a focused card). */
    openNow(key: K, via: "pointer" | "keyboard" = "keyboard") {
      clearClose();
      clearPending();
      if (openKey === key) return;
      openKey = key;
      cb.open(key, via);
    },
    enterPanel() {
      overPanel = true;
      clearClose();
    },
    leavePanel() {
      overPanel = false;
      maybeClose();
    },
    pin() {
      pins++;
      clearClose();
    },
    unpin() {
      pins = Math.max(0, pins - 1);
      if (pins === 0) maybeClose();
    },
    /** Esc, scroll, navigation: close at once. The next hover starts from scratch. */
    close: doClose,
    /** The panel unmounted by itself. */
    reset() {
      clearPending();
      clearClose();
      openKey = null;
      overPanel = false;
      pins = 0;
    },
    isOpen: () => openKey !== null,
    isPinned: () => pins > 0,
  };
}
