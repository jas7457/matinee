import { describe, expect, it } from "vitest";
import { firstRow, isTextField, MENU_ROWS, stepRow } from "./menu-keys";

describe("menu arrow keys", () => {
  it("walk down and up, wrapping round; from no row, down lands on the first and up on the last", () => {
    expect(stepRow("ArrowDown", 0, 3)).toBe(1);
    expect(stepRow("ArrowDown", 2, 3)).toBe(0);
    expect(stepRow("ArrowUp", 0, 3)).toBe(2);
    expect(stepRow("ArrowUp", 2, 3)).toBe(1);
    expect(stepRow("ArrowDown", -1, 3)).toBe(0);
    expect(stepRow("ArrowUp", -1, 3)).toBe(2);
  });
  it("other keys and empty menus do nothing", () => {
    expect(stepRow("Enter", 0, 3)).toBeNull();
    expect(stepRow("ArrowDown", 0, 0)).toBeNull();
  });
  it("text fields keep the arrow keys; buttons and links don't", () => {
    for (const t of ["INPUT", "textarea", "SELECT"]) expect(isTextField(t)).toBe(true);
    for (const t of ["BUTTON", "A", "DIV", undefined]) expect(isTextField(t)).toBe(false);
  });
  it("rows are every menuitem* role that isn't disabled (links included)", () => {
    expect(MENU_ROWS).toBe("[role^=menuitem]:not(:disabled)");
  });
  it("focus goes to the checked radio row first, else the first row (not 'whichever comes first in the document')", () => {
    const rows = { radio: { id: "checked" }, first: { id: "first" } };
    const box = (checked: boolean) => ({
      querySelector: (sel: string) => (sel === "[role=menuitemradio][aria-checked=true]" ? (checked ? rows.radio : null) : sel === MENU_ROWS ? rows.first : null),
    });
    expect(firstRow(box(true) as unknown as ParentNode)).toBe(rows.radio);
    expect(firstRow(box(false) as unknown as ParentNode)).toBe(rows.first);
  });
});
