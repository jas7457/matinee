/** Keyboard walking of a popup menu's rows (pure, so it is testable without a DOM). */

/** Every row a menu has: buttons and links with a menuitem role (radio / checkbox rows included). */
export const MENU_ROWS = "[role^=menuitem]:not(:disabled)";
/** Where focus goes when the menu opens: the checked radio row (the current shelf), else the first row (a selector list would just take the first match). */
export const firstRow = (box: ParentNode): HTMLElement | null => box.querySelector<HTMLElement>("[role=menuitemradio][aria-checked=true]") ?? box.querySelector<HTMLElement>(MENU_ROWS);

/** Fields that keep the arrow keys for themselves (a caret moves; a select changes). */
export const isTextField = (tag: string | undefined): boolean => /^(input|textarea|select)$/i.test(tag ?? "");

/** The row to focus after ArrowDown / ArrowUp from row `i` of `n` (i = -1: focus is inside the menu but on no row), wrapping round. Null: not an arrow key / no rows. */
export function stepRow(key: string, i: number, n: number): number | null {
  if (n === 0 || (key !== "ArrowDown" && key !== "ArrowUp")) return null;
  if (key === "ArrowDown") return (i + 1) % n;
  return i < 0 ? n - 1 : (i - 1 + n) % n;
}
