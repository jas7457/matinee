import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinkLab } from "./link-lab";

describe("LinkLab (server render)", () => {
  const html = renderToStaticMarkup(<LinkLab googleConfigured oauthUrl="https://accounts.google.com/o/oauth2/v2/auth?client_id=x" />);
  it("renders every test with the markup its method calls for", () => {
    expect(html).toMatch(/<a href="https:\/\/www\.themoviedb\.org\/" class="[^"]*">/); // A: plain
    expect(html).toMatch(/<a href="https:\/\/www\.themoviedb\.org\/" target="_blank" class=/); // B
    expect(html).toMatch(/<a href="https:\/\/www\.themoviedb\.org\/" target="_blank" rel="noopener noreferrer"/); // C
    expect(html).toMatch(/<a href="https:\/\/www\.themoviedb\.org\/" rel="noopener noreferrer"/); // D
    expect(html).toContain('href="/debug/pwa/go"');
    expect(html).toContain('href="/auth/start/google?next=%2Fdebug%2Fpwa"'); // H: the real sign-in component
    expect(html).toContain("Continue with Google");
    expect(html).toContain('href="https://accounts.google.com/o/oauth2/v2/auth?client_id=x"'); // I
    // never an x-safari link: navigating the installed app's window to it leaves iOS restoring an invalid address on every relaunch
    expect(html).not.toContain("x-safari");
    expect(html).toContain('href="https://letterboxd.com/tmdb/1368337/"');
    expect(html).not.toContain("example.com");
  });
  it("without Google configured there is no sign-in button and no OAuth link", () => {
    const off = renderToStaticMarkup(<LinkLab googleConfigured={false} oauthUrl={null} />);
    expect(off).not.toContain("Continue with Google");
    expect(off).not.toContain('href="https://accounts.google.com');
  });
  it("has the report tools and no data of the person", () => {
    expect(html).toContain("Copy report");
    expect(html).toContain("Unregister service worker");
    expect(html).not.toMatch(/token|password|cookie value/i);
  });
});
