/**
 * Actions that travel through sign-in (`?do=ni.on.123.<nonce>`): the signed-out visitor clicked "Not interested" / "Want to watch" / a star, we sent
 * them to sign in and, back on the page, finish what they clicked (TitlesProvider).
 *
 * A `?do=` in a URL is something anybody can put in a link, so it is only replayed when this browser tab itself started the sign-in: `signInFor`
 * stores a one-time random nonce in `sessionStorage` (per tab, not readable by other sites) and puts the same nonce in the URL; the replay needs both
 * to match, is within `PENDING_TTL_MS`, and consumes the stored record. A link someone crafted (or an old one, or one opened in another tab / browser
 * where the nonce isn't stored) is never replayed; the `do` is simply removed from the URL.
 * Decision for "no nonce" (e.g. sign-in finished in another browser / the app lost its storage): skip, do nothing, and say nothing: the visitor
 * lands on the page signed in and taps the control again. We chose that over a "Mark this as not interested?" confirm toast: a toast would be a
 * second code path for every verb, and the title's name isn't known to the provider.
 */
export const PENDING_KEY = "matinee:do";
/** How long a stored nonce stays valid (sign-in, Apple / Google screens and /welcome for a new account). */
export const PENDING_TTL_MS = 30 * 60_000;

/** The verbs TitlesProvider replays. `.<24 hex nonce>` is optional in the pattern only so that an old / crafted link is recognised and cleaned. */
export const PENDING = /^(status|rate|review|ni)\.([a-z0-9_]{1,16})\.(-?\d{1,8})(?:\.([a-f0-9]{24}))?$/;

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

/**
 * Read the `do` value of the URL. `ours` = it looks like one of our actions (so the caller removes it from the URL either way); `action` is set
 * only when the nonce matches the stored one (and is fresh): then the stored record is consumed so it can't be used twice.
 */
export function takePending(doParam: string | null, store: Store | null, now = Date.now()): { ours: boolean; action: PendingAction | null } {
  const m = PENDING.exec(doParam ?? "");
  if (!m) return { ours: false, action: null };
  const [, verb, arg, idStr, nonce] = m;
  let ok = false;
  try {
    const rec = JSON.parse(store?.getItem(PENDING_KEY) ?? "null") as { a?: unknown; n?: unknown; t?: unknown } | null;
    ok = !!nonce && !!rec && rec.n === nonce && rec.a === `${verb}.${arg}.${idStr}` && typeof rec.t === "number" && now - rec.t >= 0 && now - rec.t <= PENDING_TTL_MS;
    if (ok) store?.removeItem(PENDING_KEY);
  } catch {
    ok = false;
  }
  return { ours: true, action: ok ? { verb, arg, id: Number(idStr) } : null };
}
