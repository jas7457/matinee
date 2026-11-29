import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push() {} }) }));
vi.mock("../search/header-search", () => ({ SearchSheet: () => null }));

import { BottomBar } from "./bottom-bar";

const css = readFileSync("src/app/globals.css", "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|css)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}

describe("phone tab bar height (Round 3 #2)", () => {
  it("is one variable: a native-style row + only part of the home-indicator inset, with a floor for Safari tabs", () => {
    expect(css).toMatch(/--tabbar-row:\s*49px/);
    expect(css).toMatch(/--tabbar-pad:\s*max\(calc\(env\(safe-area-inset-bottom,\s*0px\)\s*-\s*14px\),\s*6px\)/);
    expect(css).toMatch(/--tabbar-h:\s*calc\(var\(--tabbar-row\)\s*\+\s*1px\s*\+\s*var\(--tabbar-pad\)\)/);
  });

  it("the bar is built from the row and pad variables (the 1px hairline is the +1px in --tabbar-h)", () => {
    const html = renderToStaticMarkup(<BottomBar tab="movies" />);
    expect(html).toContain("pb-[var(--tabbar-pad)]");
    expect(html).toContain("h-[var(--tabbar-row)]");
    expect(html).not.toContain("safe-area-inset-bottom");
  });

  it("everything that clears the bar reads --tabbar-h: no hard-coded 58px / 70px + inset offsets anywhere", () => {
    expect(css).toMatch(/body:has\(\[data-bottom-bar\]\)\s*{[^}]*padding-bottom:\s*var\(--tabbar-h\)/);
    expect(css).not.toContain("above-bottom-bar"); // the Settings Save bar is gone (Save is in the title row)
    const offenders = files("src").filter((p) => {
      const s = readFileSync(p, "utf8");
      return /58px\s*\+\s*env\(/.test(s) || /70px\s*\+\s*env\(/.test(s) || /calc\(70px\+env/.test(s) || /h-\[58px\]/.test(s);
    });
    expect(offenders).toEqual([]);
    // Toasts and the push prompt sit 12px above the bar.
    for (const f of ["src/components/titles-provider.tsx", "src/components/pwa/push-prompt.tsx", "src/components/filters/controls.tsx", "src/components/lists/list-items.tsx", "src/components/tv/continue-watching.tsx", "src/components/show-detail/seasons.tsx", "src/components/home-sections/carousel.tsx"]) {
      expect(readFileSync(f, "utf8"), f).toContain("max-[700px]:bottom-[calc(var(--tabbar-h)+12px)]");
    }
  });
});
