import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FROST_FADE_BAR, FROST_FADE_HEADER, FROST_ON_BAR, FROST_ON_HEADER } from "../frost";
import { STUCK_BAR, STUCK_SENTINEL } from "../use-stuck";
import { PinnedHeader } from "./pinned-header";

const css = readFileSync("src/app/globals.css", "utf8");

describe("pinned header (every width)", () => {
  it("wraps the header in the sticky shell, with a glass layer and a sentinel", () => {
    const html = renderToStaticMarkup(<PinnedHeader>row</PinnedHeader>);
    expect(html).toMatch(/class="site-pin"/);
    expect(html).toMatch(/<header[^>]*class="[^"]*\bsite-header\b/);
    expect(html).toMatch(/<i[^>]*class="site-glass /);
    expect(html).not.toContain("site-scrim");
  });

  it("overlay (movie / TV): the header floats absolutely inside the shell and has the scrim", () => {
    const html = renderToStaticMarkup(<PinnedHeader overlay>row</PinnedHeader>);
    expect(html).toMatch(/<header[^>]*class="[^"]*\babsolute\b[^"]*\btop-0\b/);
    expect(html).toMatch(/<i[^>]*class="site-scrim"/);
  });

  it("the overlay scrim is fixed to the screen at every width (the bounce moves the sticky header, never the scrim over the artwork) and fades out with the glass", () => {
    expect(css).toMatch(/\.site-scrim\s*{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.site-scrim\s*{[^}]*height:\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*var\(--header-h\)\s*\+\s*20px\)/);
    expect(css).toMatch(/\.site-header\[data-pinned\] > \.site-scrim\s*{[^}]*opacity:\s*0/);
    // No per-width scrim machinery left: the desktop scroll timeline is gone (the header is pinned, nothing scrolls away).
    expect(css).not.toContain("site-scrim-away");
    expect(css).not.toMatch(/\.site-scrim[^{]*{[^}]*animation-timeline/);
  });

  it("the scrim is one element for every width (rendered once in the overlay header; no per-width copies)", () => {
    const html = renderToStaticMarkup(<PinnedHeader overlay>row</PinnedHeader>);
    expect(html.match(/site-scrim/g)).toHaveLength(1);
  });

  it("the shell is sticky at the top at every width, above the sticky bars and below sheets", () => {
    expect(css).toMatch(/\.site-pin\s*{[^}]*position:\s*sticky[^}]*top:\s*0[^}]*z-index:\s*45/);
    expect(css).not.toMatch(/\.site-pin\s*{[^}]*position:\s*relative/);
  });

  it("--header-h is the header row (72px, 60px on a phone) and --stick-top adds the safe area", () => {
    expect(css).toMatch(/:root\s*{\s*--header-h:\s*72px/);
    expect(css).toMatch(/@media \(max-width: 700px\)\s*{\s*:root\s*{\s*--header-h:\s*60px/);
    expect(css).toMatch(/--stick-top:\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*var\(--header-h\)\)/);
    // One source for the height: the header row reads the variable at every width (no hard-coded 60px / 72px next to it).
    const header = readFileSync("src/components/site-header.tsx", "utf8");
    expect(header).toMatch(/\bh-\[var\(--header-h\)\]/);
    expect(header).not.toContain("phone:h-[var(--header-h)]");
    expect(header).not.toMatch(/h-\[(60|72)px\]/);
  });

  it("a stuck filter bar under the header carries the one hairline; the installed-app status-bar scrim is off wherever the header is pinned", () => {
    expect(css).toMatch(/body:has\(\[data-stuck\]\) \.site-header > \.site-glass\s*{[^}]*border-color:\s*transparent/);
    expect(css).toMatch(/body:has\(\.site-pin\)::before\s*{\s*display:\s*none/);
    // None of this is gated to phones any more.
    expect(css).not.toMatch(/@media \(max-width: 700px\)\s*{\s*body:has\(\.site-pin\)/);
    expect(css).not.toMatch(/@media \(max-width: 700px\)\s*{\s*body:has\(\[data-stuck\]\)/);
  });

  it("the hover preview never covers the pinned header row (minTop), and the sentinel for the overlay glass has a wide offset", () => {
    expect(readFileSync("src/components/hover-preview/panel.tsx", "utf8")).toContain("minTop");
    const html = renderToStaticMarkup(<PinnedHeader overlay at={90} atWide={170}>row</PinnedHeader>);
    expect(html).toContain("--at:90px");
    expect(html).toContain("--at-wide:170px");
    expect(html).toContain("min-[701px]:top-[var(--at-wide)]");
    // atWide defaults to at.
    expect(renderToStaticMarkup(<PinnedHeader at={4}>row</PinnedHeader>)).toContain("--at-wide:4px");
  });

  it("anchors clear the header (and a sticky filter bar) at every width", () => {
    expect(css).toMatch(/html\s*{[^}]*scroll-padding-top:\s*calc\(var\(--stick-top\)\s*\+\s*12px\)/);
    expect(css).toMatch(/html:has\(\.sticky-bar\)\s*{\s*scroll-padding-top:\s*calc\(var\(--stick-top\)\s*\+\s*72px\)/);
  });

  it("sticky side panels (Settings nav, movie page side column) stick below the header, not under it", () => {
    for (const f of ["src/components/account/settings-nav.tsx", "src/components/movie-detail/side-column.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("top-[calc(var(--stick-top)+24px)]");
      expect(src).not.toMatch(/sticky[^"'`]*top-6\b/);
    }
  });

  it("keyboard focus inside the pinned header / a stuck bar never scrolls the page (Chrome's focus scroll + scroll-padding jumped it up)", () => {
    expect(css).toMatch(/:is\(\.site-pin,\s*\.sticky-bar\)\s*\*\s*{\s*scroll-margin-top:\s*-200px/);
    expect(css).toMatch(/html:has\(\.site-pin input:focus\)\s*{\s*scroll-padding-top:\s*0/);
  });

  it("sticky filter bars stick below the header (never at the bare safe-area inset)", () => {
    expect(STUCK_BAR).toContain("top-[var(--stick-top)]");
    expect(STUCK_BAR).not.toContain("top-[env(safe-area-inset-top)]");
    for (const f of ["src/components/filters/controls.tsx", "src/components/lists/list-toolbar.tsx", "src/components/activity/activity-toolbar.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/sticky[^"'`]*top-\[env\(safe-area-inset-top\)\]/);
    }
  });

  it("the stuck sentinel follows --stick-top in CSS (a rotation can't leave it stale): no pixels read once", () => {
    expect(STUCK_SENTINEL).toContain("var(--stick-top)");
    expect(STUCK_SENTINEL).toMatch(/\brelative\b/);
    const src = readFileSync("src/components/use-stuck.ts", "utf8");
    expect(src).not.toMatch(/rootMargin:\s*`/); // no computed (template) margin
    expect(src).not.toContain("getComputedStyle");
    for (const f of ["src/components/filters/controls.tsx", "src/components/lists/list-toolbar.tsx"]) {
      expect(readFileSync(f, "utf8")).toContain("className={STUCK_SENTINEL}");
    }
  });

  it("the header glass and the stuck bars share one frosted look (variables, not numbers) and keep no always-on filter", () => {
    const all = [STUCK_BAR, FROST_ON_BAR, FROST_ON_HEADER, FROST_FADE_BAR, FROST_FADE_HEADER, readFileSync("src/components/nav/pinned-header.tsx", "utf8")].join(" ");
    expect(FROST_ON_BAR).toContain("var(--frost-filter)");
    expect(FROST_ON_HEADER).toContain("var(--frost-filter)");
    expect(FROST_ON_BAR).toContain("--frost-bg");
    expect(FROST_ON_HEADER).toContain("--frost-bg");
    expect(all).not.toMatch(/backdrop-blur-0|backdrop-saturate-100|rgb\(9_13_32/);
    expect(css).toMatch(/--frost-filter:\s*blur\(20px\)\s*saturate\(1\.8\)/);
    expect(css).toMatch(/--frost-bg:\s*rgb\(9 13 32 \/ 0\.55\)/);
    // The header's glass applies at every width, like the sticky rule (no `phone:` gate left).
    expect(FROST_ON_HEADER).not.toContain("phone:");
    expect(FROST_ON_HEADER).not.toContain("max-[700px]");
    expect(FROST_ON_HEADER).toContain("group-data-[pinned]/h:");
  });

  it("the pending line sits under the header at every width (not under the clock)", () => {
    for (const f of ["src/components/filters/controls.tsx", "src/components/lists/list-toolbar.tsx", "src/components/activity/activity-toolbar.tsx"]) {
      expect(readFileSync(f, "utf8")).toMatch(/skeleton fixed inset-x-0 top-\[var\(--stick-top\)\]/);
    }
  });
});
