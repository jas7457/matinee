import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LIST_PARAMS } from "@/lib/list-view";
import { ListToolbar } from "./list-toolbar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/l/x" }));

describe("ListToolbar (shares its pill and menu parts with the activity browser)", () => {
  it("still renders its pills, count and sort", () => {
    const h = renderToStaticMarkup(createElement(ListToolbar, { slug: "x", k: null, params: { ...DEFAULT_LIST_PARAMS, mine: true, genres: ["Drama"] }, genres: [{ name: "Drama", count: 2 }], total: 3, size: 5, ranked: false, signedIn: true }));
    for (const label of ["Genre: Drama", "Released: Any year", "Length: Any length", "Watched: Any status", "Sort by: List order"]) expect(h).toContain(label);
    expect(h).toContain("On my services");
    expect(h).toContain("Reset");
    expect(h).toContain("of 5 movies");
  });
});
