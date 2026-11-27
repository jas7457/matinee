import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FALLBACK_AFTER_MS, SignInButtons } from "./sign-in-buttons";

describe("SignInButtons", () => {
  it("a normal browser (and the server render) gets exactly the two provider buttons: no Safari fallback, nothing else", () => {
    const html = renderToStaticMarkup(<SignInButtons providers={["google", "apple"]} next="/movie/1" />);
    expect(html).toContain("Continue with Google");
    expect(html).toContain("Continue with Apple");
    expect(html).not.toMatch(/Safari|Trouble signing in|app-link/i);
  });
  it("the server render is always the normal redirect flow (only the installed iOS 17+ app switches to the Safari handoff, after hydration)", () => {
    const html = renderToStaticMarkup(<SignInButtons providers={["google"]} next="/" />);
    expect(html).not.toMatch(/Finish signing in|Open Safari/);
  });
  it("only the providers that are configured", () => {
    const html = renderToStaticMarkup(<SignInButtons providers={["google"]} next="/" />);
    expect(html).toContain("Continue with Google");
    expect(html).not.toContain("Continue with Apple");
  });
  it("the fallback opens by itself 20 seconds after the app comes back without a session", () => {
    expect(FALLBACK_AFTER_MS).toBe(20_000);
  });
});

import { AppLinkFallback } from "./app-link-fallback";

describe("AppLinkFallback", () => {
  it("starts as one quiet text link (no code, no request) until it is tapped or opens itself", () => {
    const html = renderToStaticMarkup(<AppLinkFallback next="/" autoOpen={false} />);
    expect(html).toContain("Trouble signing in? Sign in with Safari instead");
    expect(html).not.toMatch(/btn-primary|Copy link/);
  });
});

describe("AppLinkFallback handoff variant (the installed iOS app's primary sign-in)", () => {
  it("renders a calm waiting state with Cancel, not the manual code screen", () => {
    const html = renderToStaticMarkup(<AppLinkFallback next="/" autoOpen variant="handoff" />);
    expect(html).toContain("Opening Safari");
    expect(html).toContain("Cancel");
    expect(html).not.toMatch(/Trouble signing in|Copy link|Getting a code/);
  });
});
