import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push() {} }) }));
vi.mock("../search/header-search", () => ({ SearchSheet: () => null }));

import { isTypingField, keyboardIsOpen } from "./bottom-bar";

/** A stand-in for the focused element: only what isTypingField reads. */
const el = (tagName: string, extra: { type?: string; isContentEditable?: boolean; isConnected?: boolean } = {}) => ({ tagName, type: "text", isContentEditable: false, isConnected: true, ...extra }) as unknown as Element;

describe("isTypingField (does the focused element open the on-screen keyboard?)", () => {
  it("is false for nothing focused", () => {
    expect(isTypingField(null)).toBe(false);
  });
  it("is false for an element that was removed from the page (WebKit fires no focusout then)", () => {
    expect(isTypingField(el("INPUT", { isConnected: false }))).toBe(false);
    expect(isTypingField(el("TEXTAREA", { isConnected: false }))).toBe(false);
  });
  it("is true for text-taking inputs", () => {
    for (const type of ["text", "search", "email", "password", "url", "tel", "number", "date"]) expect(isTypingField(el("INPUT", { type }))).toBe(true);
  });
  it("is false for inputs that open no keyboard", () => {
    for (const type of ["checkbox", "radio", "button", "submit", "reset", "range", "file", "color", "image"]) expect(isTypingField(el("INPUT", { type }))).toBe(false);
  });
  it("is true for a textarea and a contentEditable element, false for other elements", () => {
    expect(isTypingField(el("TEXTAREA"))).toBe(true);
    expect(isTypingField(el("DIV", { isContentEditable: true }))).toBe(true);
    expect(isTypingField(el("DIV"))).toBe(false);
    expect(isTypingField(el("BUTTON"))).toBe(false);
    expect(isTypingField(el("A"))).toBe(false);
    expect(isTypingField(el("BODY"))).toBe(false);
  });
});

describe("keyboardIsOpen", () => {
  it("needs a touch device AND a text field focused", () => {
    expect(keyboardIsOpen(true, el("INPUT", { type: "search" }))).toBe(true);
    expect(keyboardIsOpen(false, el("INPUT", { type: "search" }))).toBe(false); // a narrow desktop window keeps the bar
    expect(keyboardIsOpen(true, el("BUTTON"))).toBe(false);
    expect(keyboardIsOpen(true, null)).toBe(false);
    expect(keyboardIsOpen(true, el("INPUT", { isConnected: false }))).toBe(false);
  });
});
