import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { STUCK_BAR } from "../use-stuck";
import { PinnedHeader } from "./pinned-header";

const css = readFileSync("src/app/globals.css", "utf8");

describe("pinned phone header", () => {
  it("wraps the header in the sticky shell, with a glass layer and a sentinel", () => {
    const html = renderToStaticMarkup(<PinnedHeader>row</PinnedHeader>);
    expect(html).toMatch(/<div class="site-pin"><header[^>]*class="[^"]*site-header[^"]*"[^>]*><i aria-hidden="true" class="site-glass /);
    expect(html).not.toContain("site-scrim");
  });

  it("overlay (movie / TV): the header floats absolutely inside the shell and has the scrim", () => {
    const html = renderToStaticMarkup(<PinnedHeader overlay>row</PinnedHeader>);
    expect(html).toMatch(/<header[^>]*class="[^"]*absolute inset-x-0 top-0/);
    expect(html).toContain('class="site-scrim"');
  });

  it("the shell is sticky at the top on phones only, above the sticky bars and below sheets", () => {
    const phone = css.slice(css.indexOf("@media (max-width: 700px) {\n  :root {\n    --header-h"));
    expect(phone).toMatch(/\.site-pin\s*{\s*position: sticky;\s*top: 0;/);
    expect(css).toMatch(/\.site-pin\s*{\s*position: relative;\s*z-index: 45;/);
  });

  it("--header-h matches the header row and --stick-top adds the safe area", () => {
    expect(css).toMatch(/--header-h: 60px/);
    expect(readFileSync("src/components/site-header.tsx", "utf8")).toContain("h-[60px]");
    expect(css).toMatch(/--stick-top: calc\(env\(safe-area-inset-top, 0px\) \+ var\(--header-h\)\)/);
  });

  it("sticky filter bars stick below the header (never at the bare safe-area inset)", () => {
    expect(STUCK_BAR).toContain("top-[var(--stick-top)]");
    expect(STUCK_BAR).not.toContain("top-[env(safe-area-inset-top)]");
    for (const f of ["src/components/filters/controls.tsx", "src/components/lists/list-toolbar.tsx", "src/components/activity/activity-toolbar.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/sticky[^"'`]*top-\[env\(safe-area-inset-top\)\]/);
    }
  });
});
