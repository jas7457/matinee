/**
 * Actions that travel through sign-in (`?do=ni.on.123.<nonce>`): the signed-out visitor clicked "Not interested" / a star / an episode check /
 * "Join" / "Add to list" / "Save view…", we sent them to sign in and, back on the page, finish what they clicked.
 *
 * A `?do=` in a URL is something anybody can put in a link (a GET with a side effect), so it is only replayed when this browser tab itself
 * started the sign-in: `signInHref` stores a one-time random nonce in `sessionStorage` (per tab, not readable by other sites) and puts the same
 * nonce in the URL; the replay needs both to match, is within `PENDING_TTL_MS`, and consumes the stored record. A link someone crafted (or an
 * old one, or one opened in another tab / browser where the nonce isn't stored) is never replayed; the `do` is simply removed from the URL.
 * Decision for "no nonce" (e.g. sign-in finished in another browser / the app lost its storage / the "Sign in with Safari instead" handoff): skip,
 * do nothing, and say nothing: the visitor lands on the page signed in and taps the control again. We chose that over a confirm toast: a toast
 * would be a second code path for every verb.
 *
 * Every `do=` reader goes through `consumePendingFromUrl(parse)` (a guard test, `pending-action.test.ts`, fails on any other reader of `do`);
 * each site only says which action strings it understands. Sites: TitlesProvider (status, rate, review, ni), the season list (ep, season,
 * rate-*, review-*), the notify bell (notify), the list bar (join), the add-to-list picker (addlist.<key>), the filter bar (saveview).
 * The "Join" of a collaborative list is not a shared-link action: the share link (`?k=<token>`) only shows the Join button, the person taps it.
 */
export const PENDING_KEY = "matinee:do";
/** How long a stored nonce stays valid (sign-in, Apple / Google screens and /welcome for a new account). */
export const PENDING_TTL_MS = 30 * 60_000;

/** The verbs TitlesProvider replays. */
const TITLE_ACTION = /^(status|rate|review|ni)\.([a-z0-9_]{1,16})\.(-?\d{1,8})$/;
const NONCE_TAIL = /^(.+)\.([a-f0-9]{24})$/;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type PendingAction = { verb: string; arg: string; id: number };

function randomNonce(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `action` + a fresh nonce (remembered in `store`) for the `do=` value of a sign-in link. With no usable storage the action just won't replay. */
export function startPending(action: string, store: Store | null, now = Date.now(), nonce = randomNonce()): string {
  try {
    store?.setItem(PENDING_KEY, JSON.stringify({ a: action, n: nonce, t: now }));
  } catch {
    /* storage blocked: nothing to match later, so nothing is replayed */
  }
  return `${action}.${nonce}`;
}

/** One-word actions: "Save current filters as a view…" (opens the name field) and "Join to add movies" (collaborative list). */
export const SAVE_VIEW = "saveview";
export const JOIN = "join";
export const parseSaveView = (text: string) => (text === SAVE_VIEW ? text : null);
export const parseJoin = (text: string) => (text === JOIN ? text : null);
/** "Add to list" for one title (a TV show's key is negative, see title-key.ts): reopens that title's picker. */
export const addListDo = (key: number) => `addlist.${key}`;
export const parseAddList = (key: number) => (text: string) => (text === addListDo(key) ? text : null);

/** `do` value → the action and its nonce (null when there is none). Nothing else in the value is interpreted here. */
export function splitNonce(doParam: string): { action: string; nonce: string | null } {
  const m = NONCE_TAIL.exec(doParam);
  return m ? { action: m[1], nonce: m[2] } : { action: doParam, nonce: null };
}

/**
 * Read the `do` value of the URL for a site that understands the actions `parse` accepts (it receives the action WITHOUT the nonce and returns
 * the parsed action or null). `ours` = it is one of this site's actions (so the caller removes `do` from the URL either way); `action` is set
 * only when the nonce matches the stored one (and is fresh): then the stored record is consumed so it can't be used twice.
 */
export function takePendingAs<T>(doParam: string | null, store: Store | null, parse: (action: string) => T | null, now = Date.now()): { ours: boolean; action: T | null } {
  if (!doParam) return { ours: false, action: null };
  const { action: text, nonce } = splitNonce(doParam);
  const parsed = parse(text);
  if (parsed === null) return { ours: false, action: null };
  let ok = false;
  try {
    const rec = JSON.parse(store?.getItem(PENDING_KEY) ?? "null") as { a?: unknown; n?: unknown; t?: unknown } | null;
    ok = !!nonce && !!rec && rec.n === nonce && rec.a === text && typeof rec.t === "number" && now - rec.t >= 0 && now - rec.t <= PENDING_TTL_MS;
    if (ok) store?.removeItem(PENDING_KEY);
  } catch {
    ok = false;
  }
  return { ours: true, action: ok ? parsed : null };
}

export function parseTitleAction(text: string): PendingAction | null {
  const m = TITLE_ACTION.exec(text);
  return m ? { verb: m[1], arg: m[2], id: Number(m[3]) } : null;
}

/** TitlesProvider's verbs (kept for its tests). */
export function takePending(doParam: string | null, store: Store | null, now = Date.now()) {
  return takePendingAs(doParam, store, parseTitleAction, now);
}

/** `do` removed from a URL (everything else, including the hash, untouched). */
export function withoutDo(href: string): string {
  const url = new URL(href, "http://x");
  url.searchParams.delete("do");
  return url.pathname + url.search + url.hash;
}

/** The pure core of `consumePendingFromUrl`: what to do with this URL. `cleanUrl` is set when `do` must be removed from it. */
export function readPendingFromHref<T>(href: string, store: Store | null, parse: (action: string) => T | null, now = Date.now()): { ours: boolean; action: T | null; cleanUrl: string | null } {
  const r = takePendingAs(new URL(href, "http://x").searchParams.get("do"), store, parse, now);
  return { ...r, cleanUrl: r.ours ? withoutDo(href) : null };
}

/** This tab's sessionStorage, or null when the browser blocks it. */
export function tabStore(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Back from sign-in, in a client effect: look at `?do=` of the current page. If it is an action `parse` understands, remove `do` from the
 * address bar (whether or not it is replayed) and return it only when this tab started the sign-in (nonce matches, consumed). Otherwise untouched.
 */
export function consumePendingFromUrl<T>(parse: (action: string) => T | null): { ours: boolean; action: T | null } {
  const { cleanUrl, ...r } = readPendingFromHref(window.location.href, tabStore(), parse);
  if (cleanUrl !== null) window.history.replaceState(null, "", cleanUrl);
  return r;
}

/** `/sign-in?next=<this page with ?do=<action>.<nonce>>`: the nonce is remembered in this tab (see the header). `now` / `store` only for tests. */
export function signInHref(action: string, here = new URL(window.location.href), store: Store | null = tabStore(), now = Date.now()): string {
  here.searchParams.set("do", startPending(action, store, now));
  return `/sign-in?next=${encodeURIComponent(here.pathname + here.search)}`;
}
