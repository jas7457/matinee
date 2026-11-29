/**
 * "A card's quick-actions menu is open" as a page-wide fact, so the hover preview stays out of the way (it closes when the menu opens and
 * doesn't reopen while it is open). No React: the preview host and the card both read / write the same attribute and event.
 */
export const CARD_MENU_EVENT = "matinee:card-menu";
const ATTR = "data-card-menu";

export function setCardMenuOpen(open: boolean): void {
  if (typeof document === "undefined") return;
  document.body.toggleAttribute(ATTR, open);
  if (open) document.dispatchEvent(new Event(CARD_MENU_EVENT));
}

export const isCardMenuOpen = (): boolean => typeof document !== "undefined" && document.body.hasAttribute(ATTR);
