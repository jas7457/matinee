import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ContactSection } from "@/components/contact-line";
import { SiteFooter } from "@/components/site-footer";
import { CONTACT_EMAIL, MIN_AGE, TMDB_NOTICE } from "@/lib/site";

vi.mock("@/components/site-header", () => ({ SiteHeader: () => null }));

import CreditsPage from "./credits/page";
import PrivacyPage from "./privacy/page";
import TermsPage from "./terms/page";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ");

describe("licensing and attribution", () => {
  it("the TMDB notice is TMDB's exact required wording, on /credits next to the logo", () => {
    expect(TMDB_NOTICE).toBe("This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.");
    const html = renderToStaticMarkup(createElement(CreditsPage));
    expect(text(html)).toContain(TMDB_NOTICE);
    expect(html).toContain('src="/tmdb-logo.svg"');
    expect(html).toContain('href="https://www.themoviedb.org"');
    expect(html).not.toContain("This product uses the TMDB API");
  });

  it("/credits credits OMDb (the IMDb episode ratings) with its CC BY-NC 4.0 licence", () => {
    const html = renderToStaticMarkup(createElement(CreditsPage));
    expect(html).toContain('href="https://www.omdbapi.com"');
    expect(html).toContain('href="https://creativecommons.org/licenses/by-nc/4.0/"');
    expect(text(html)).toContain("IMDb ratings of TV episodes come from the OMDb API");
  });

  it("the old wording is gone from the docs and the code", () => {
    for (const f of ["AGENTS.md", "PLAN.md", "src/app/credits/page.tsx"]) expect(readFileSync(f, "utf8")).not.toContain("This product uses the TMDB API");
  });

  it("the logo is TMDB's current one (the short blue mark), not the old gradient wordmark", () => {
    const svg = readFileSync("public/tmdb-logo.svg", "utf8");
    expect(svg).toContain('viewBox="0 0 190.24 81.52"');
    expect(svg).not.toContain('viewBox="0 0 273.42 35.52"');
  });

  it("every page's footer says streaming data is provided by JustWatch, linked, next to Credits / Privacy / Terms", () => {
    const html = renderToStaticMarkup(createElement(SiteFooter));
    expect(text(html)).toContain("Streaming data provided by JustWatch");
    expect(html).toMatch(/<a href="https:\/\/www\.justwatch\.com"[^>]*>\s*JustWatch\s*<\/a>/);
    for (const href of ["/credits", "/privacy", "/terms"]) expect(html).toContain(`href="${href}"`);
  });

  it("the pages that show provider logos all render the footer", () => {
    // list, search, person, library, profile, list pages, TV, movie and show pages
    for (const f of ["page", "tv/page", "search/page", "theaters/page", "person/[id]/page", "library/page", "u/[handle]/page", "l/[slug]/page", "movie/[id]/page", "tv/[id]/page"]) {
      expect(readFileSync(`src/app/${f}.tsx`, "utf8"), f).toContain("<SiteFooter />");
    }
  });
});

describe("/terms and /privacy", () => {
  it("terms state the minimum age", () => {
    expect(MIN_AGE).toBe(13);
    expect(text(renderToStaticMarkup(createElement(TermsPage)))).toContain("at least 13 years old");
  });

  it("privacy says how Google sign-in data is used and stored, that it isn't sold or shared, and how to delete the account", () => {
    const t = text(renderToStaticMarkup(createElement(PrivacyPage)));
    expect(t).toContain("name, email address and profile picture");
    expect(t).toContain("never shown to other people");
    expect(t).toContain("stored in our database");
    expect(t).toMatch(/don't sell or share your data \(including what we get from Google or Apple\)/);
    expect(t).toContain("Delete account");
    expect(t).toContain("immediately");
  });

  it("the contact line is hidden while CONTACT_EMAIL is empty, and shown as a mailto link once it is set", () => {
    // TODO(owner): fill in CONTACT_EMAIL in src/lib/site.ts; the pages then show it by themselves.
    const onPages = text(renderToStaticMarkup(createElement(TermsPage))) + text(renderToStaticMarkup(createElement(PrivacyPage)));
    if (CONTACT_EMAIL) expect(onPages).toContain(CONTACT_EMAIL);
    else {
      expect(renderToStaticMarkup(createElement(ContactSection))).toBe("");
      expect(onPages).not.toContain("Contact");
    }
    expect(renderToStaticMarkup(createElement(ContactSection, { email: "" }))).toBe("");
    const html = renderToStaticMarkup(createElement(ContactSection, { email: "owner@example.com" }));
    expect(html).toContain('href="mailto:owner@example.com"');
    expect(html).toContain("Contact");
  });
});
