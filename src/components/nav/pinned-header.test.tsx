import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FROST_FADE_BAR, FROST_FADE_HEADER, FROST_ON_BAR, FROST_ON_HEADER } from "../frost";
import { STUCK_BAR, STUCK_SENTINEL } from "../use-stuck";
import { PinnedHeader } from "./pinned-header";

const css = readFileSync("src/app/globals.css", "utf8");

describe("pinned phone header", () => {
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

  it("the overlay scrim is fixed to the screen on phones (iOS's top bounce moves the sticky header, never the scrim over the artwork)", () => {
    const phone = css.slice(css.indexOf("@media (max-width: 700px) {\n  :root {\n    --header-h"));
    expect(phone).toMatch(/\.site-scrim\s*{[^}]*position:\s*fixed/);
    expect(phone).toMatch(/\.site-header\[data-pinned\] > \.site-scrim\s*{[^}]*opacity:\s*0/);
  });

  it("desktop: the scrim is fixed too, slid up by the scroll (scroll timeline, clamped at the bounce), absolute inside the header without timelines", () => {
    // Fallback (no scroll timelines, e.g. Firefox): part of the scrolling header, as before. No JS.
    expect(css).toMatch(/\.site-glass,\s*\.site-scrim\s*{[^}]*position:\s*absolute/);
    const start = css.indexOf("@supports (animation-timeline: scroll()) {\n  @media (min-width: 701px) {\n    .site-scrim");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("@keyframes site-scrim-away"));
    expect(block).toMatch(/position:\s*fixed/);
    // Same size as the old header-relative scrim: row 72px + safe area + 20px; the animation range is that same height.
    expect(block).toMatch(/--scrim-h:\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*72px\s*\+\s*20px\)/);
    expect(block).toMatch(/height:\s*var\(--scrim-h\)/);
    expect(block).toMatch(/animation-timeline:\s*scroll\(root block\)/);
    expect(block).toMatch(/animation-range:\s*0px var\(--scrim-h\)/);
    expect(block).toMatch(/animation:\s*site-scrim-away linear both/); // `both`: clamped at negative scroll (the bounce)
    // It leaves 1:1 with the scroll, like the header it used to ride with, and it is the desktop header's height (72px).
    expect(css).toMatch(/@keyframes site-scrim-away\s*{\s*to\s*{\s*transform:\s*translate3d\(0,\s*-100%,\s*0\)/);
    expect(readFileSync("src/components/site-header.tsx", "utf8")).toContain("wide:h-[72px]");
    // Phones keep their own rule (no timeline there).
    expect(block).toContain("min-width: 701px");
  });

  it("the scrim is one element for every width (rendered once in the overlay header; no per-width copies)", () => {
    const html = renderToStaticMarkup(<PinnedHeader overlay>row</PinnedHeader>);
    expect(html.match(/site-scrim/g)).toHaveLength(1);
  });

  it("the shell is sticky at the top on phones only, above the sticky bars and below sheets", () => {
    const phone = css.slice(css.indexOf("@media (max-width: 700px) {\n  :root {\n    --header-h"));
    expect(phone).toMatch(/\.site-pin\s*{[^}]*position:\s*sticky[^}]*top:\s*0/);
    expect(css).toMatch(/\.site-pin\s*{[^}]*position:\s*relative[^}]*z-index:\s*45/);
  });

  it("--header-h matches the header row and --stick-top adds the safe area", () => {
    expect(css).toMatch(/--header-h: 60px/);
    expect(css).toMatch(/--stick-top:\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*var\(--header-h\)\)/);
    // One source for the height: the header row reads the variable on phones (no hard-coded 60px next to it).
    const header = readFileSync("src/components/site-header.tsx", "utf8");
    expect(header).toContain("phone:h-[var(--header-h)]");
    expect(header).not.toContain("h-[60px]");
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
    // The header's glass only applies on phones, with the same breakpoint as the sticky rule.
    expect(FROST_ON_HEADER).toContain("phone:");
    expect(FROST_ON_HEADER).not.toContain("max-[700px]");
  });

  it("the pending line sits under the header on phones (not under the clock)", () => {
    for (const f of ["src/components/filters/controls.tsx", "src/components/lists/list-toolbar.tsx", "src/components/activity/activity-toolbar.tsx"]) {
      expect(readFileSync(f, "utf8")).toMatch(/skeleton fixed inset-x-0 top-0 phone:top-\[var\(--stick-top\)\]/);
    }
  });
});
