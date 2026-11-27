import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { LibraryIntro } from "@/components/library/intro";

describe("Library, signed out", () => {
  it("explains what it does and offers Google sign-in back to /library (no redirect)", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "x");
    vi.stubEnv("GOOGLE_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
    const html = renderToStaticMarkup(createElement(LibraryIntro));
    expect(html).toContain("Your library");
    expect(html).toMatch(/want to watch/i);
    expect(html).toMatch(/Check off episodes/);
    expect(html).toMatch(/Make lists/);
    expect(html).toMatch(/Get told when/);
    expect(html).toMatch(/Google/);
    vi.unstubAllEnvs();
  });
});
