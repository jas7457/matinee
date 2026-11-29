/**
 * "A card's quick-actions menu is open" as a page-wide fact, so the hover preview stays out of the way (it closes when the menu opens and
 * doesn't reopen while it is open). No React: the preview host and the card both read / write the same attribute and event.
 *
 * Also the registry the one delegated long-press host uses: each card registers how to open its menu, the host finds the card under the finger.
 */
export const CARD_MENU_EVENT = "matinee:card-menu";
const ATTR = "data-card-menu";
const CARD = "data-card";
/** A card's main link (title, or a carousel tile): what gets focus, and what a long-press may start on. */
export const CARD_MAIN_LINK = "h3 a, a[data-preview]";

export function setCardMenuOpen(open: boolean): void {
  if (typeof document === "undefined") return;
  document.body.toggleAttribute(ATTR, open);
  if (open) document.dispatchEvent(new Event(CARD_MENU_EVENT));
}

export const isCardMenuOpen = (): boolean => typeof document !== "undefined" && document.body.hasAttribute(ATTR);

const openers = new WeakMap<Element, () => void>();

/** A card says how its menu opens (as from a long-press); returns the undo. */
export function registerCard(card: Element, open: () => void): () => void {
  openers.set(card, open);
  return () => {
    if (openers.get(card) === open) openers.delete(card);
  };
}

/** The card (element with `data-card`) a touch landed in, if it registered. */
export const cardOf = (target: EventTarget | null): Element | null => (target instanceof Element ? target.closest(`[${CARD}]`) : null);

/** Open the menu of the card under `target`. False when there is none. */
export function openCardMenuAt(target: EventTarget | null): boolean {
  const card = cardOf(target);
  const open = card && openers.get(card);
  open?.();
  return !!open;
}

/** Presses on these keep their own behaviour: only the card's main link (title / poster / tile) starts a long-press. */
export function ignoreCardPress(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  const hit = target.closest("a, button");
  if (hit && !hit.matches(CARD_MAIN_LINK)) return true;
  const card = cardOf(target);
  return !card || !openers.has(card);
}

/** Index of the card to hand focus to when card `i` of `n` leaves its grid: the next one, else the previous, else none. */
export const focusAfterRemoval = (i: number, n: number): number | null => (i + 1 < n ? i + 1 : i > 0 ? i - 1 : null);

/**
 * `card` is about to leave its grid (Not interested): move focus to the next card's main link (the previous one at the end), so a keyboard
 * user doesn't fall back to the top of the page. Returns whether focus moved.
 */
export function focusNextCard(card: Element): boolean {
  const cards = [...document.querySelectorAll(`[${CARD}]`)];
  const next = focusAfterRemoval(cards.indexOf(card), cards.length);
  const link = next === null ? null : cards[next].querySelector<HTMLElement>(CARD_MAIN_LINK);
  link?.focus();
  return !!link;
}
