import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/library", useRouter: () => ({ push() {} }) }));
vi.mock("../search/header-search", () => ({ SearchSheet: () => null }));

import { BottomBar } from "./bottom-bar";
import { PrimaryNav } from "./primary-nav";

const text = (h: string) => h.replace(/<[^>]*>/g, "");
const current = (html: string) => [...html.matchAll(/<a [^>]*aria-current="page"[^>]*>(.*?)<\/a>/g)].map((m) => text(m[1]));

describe("header and phone bar", () => {
  it("the header reads Movies · TV · Library and marks Library on /library", () => {
    const html = renderToStaticMarkup(createElement(PrimaryNav, { tab: "library" }));
    expect([...html.matchAll(/<a [^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(["Movies", "TV", "Library"]);
    expect(current(html)).toEqual(["Library"]);
  });
  it("marks nothing while the tab is unknown", () => {
    expect(current(renderToStaticMarkup(createElement(PrimaryNav, { tab: null })))).toEqual([]);
  });
  it("the phone bar's Library tab is current on the same state", () => {
    const html = renderToStaticMarkup(createElement(BottomBar, { tab: "library" }));
    expect(current(html)).toEqual(["Library"]);
    expect(html).toContain('href="/library"');
  });
});
