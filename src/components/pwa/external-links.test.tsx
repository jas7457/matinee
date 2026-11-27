import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExternalLinks, openExternalInSafari } from "./external-links";

const base = { href: "https://matinee-topaz.vercel.app/movie/1", origin: "https://matinee-topaz.vercel.app" };
function click(href: string | undefined, over: { button?: number; defaultPrevented?: boolean; download?: boolean } = {}) {
  let prevented = false;
  const went: string[] = [];
  const a = href === undefined ? null : { href, hasAttribute: (n: string) => n === "download" && !!over.download };
  const e = { defaultPrevented: over.defaultPrevented ?? false, button: over.button ?? 0, target: { closest: () => a }, preventDefault: () => (prevented = true) };
  const took = openExternalInSafari(e, base, (u) => went.push(u));
  return { took, prevented, went };
}

describe("openExternalInSafari (the delegated click handler)", () => {
  it("an IMDb / Netflix link goes through x-safari-https and the browser's own navigation is cancelled", () => {
    const r = click("https://www.imdb.com/title/tt0111161/");
    expect(r).toEqual({ took: true, prevented: true, went: ["x-safari-https://www.imdb.com/title/tt0111161/"] });
    expect(click("https://www.netflix.com/title/80100172").went).toEqual(["x-safari-https://www.netflix.com/title/80100172"]);
  });
  it("in-scope links, mailto / tel, downloads, non-primary buttons and already handled clicks are left alone", () => {
    for (const r of [
      click("https://matinee-topaz.vercel.app/tv"),
      click("mailto:a@b.c"),
      click("tel:1"),
      click("https://www.imdb.com/", { download: true }),
      click("https://www.imdb.com/", { button: 1 }),
      click("https://www.imdb.com/", { defaultPrevented: true }),
      click(undefined), // not on a link
    ])
      expect(r).toEqual({ took: false, prevented: false, went: [] });
  });
  it("renders nothing (and, with no window, attaches nothing)", () => {
    expect(renderToStaticMarkup(<ExternalLinks />)).toBe("");
  });
});
