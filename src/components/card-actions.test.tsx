import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/account-actions", () => ({ rateTitle: async () => ({ ok: true }), reviewTitle: async () => ({ ok: true }), removeTitleAction: async () => ({ ok: true }), setTitleStatus: async () => ({ ok: true }), markNotInterestedAction: async () => ({ ok: true }), unmarkNotInterestedAction: async () => ({ ok: true }), undoNotInterestedAction: async () => ({ ok: true }) }));
vi.mock("@/app/tv-actions", () => ({ clearShowProgressAction: async () => ({ ok: true }) }));
vi.mock("./hover-preview/host", () => ({ HoverPreviewHost: () => null }));
// The popup / sheet are portaled and client-only: draw their rows inline so the items can be read.
vi.mock("./lists/floating-menu", () => ({
  FloatingMenu: ({ children, label, header }: { children: React.ReactNode; label: string; header?: React.ReactNode }) => (
    <div role="menu" aria-label={label}>
      {header}
      {children}
    </div>
  ),
  MENU_ROW: "row",
}));

import { CardActions, CardSheetHeader } from "./card-actions";
import { PosterCard } from "./movie-card";
import { HideWhenNotInterested } from "./not-interested";
import { CardShelfButton, Menu, PageShelfButton } from "./shelf-menu";
import { type ClientTitle, TitlesProvider } from "./titles-provider";

const render = (node: React.ReactNode, initial: Record<number, ClientTitle> = {}, signedIn = true, notInterested: number[] = []) => renderToStaticMarkup(<TitlesProvider initial={initial} signedIn={signedIn} notInterested={notInterested}>{node}</TitlesProvider>);
const menu = (id: number, initial: Record<number, ClientTitle> = {}) => render(<Menu id={id} anchor={{} as HTMLElement} align="right" onClose={() => {}} withNotInterested label="Actions" />, initial);
const labels = (html: string) => [...html.matchAll(/<span class="flex-1">([^<]*)<\/span>/g)].map((m) => m[1]);

describe("the quick-actions menu items", () => {
  it("a movie not on a shelf: Want to watch · Watching · Watched · Not interested (no Stopped, nothing to remove yet)", () => {
    const html = menu(7);
    expect(labels(html)).toEqual(["Want to watch", "Watching", "Watched", "Not interested"]);
    expect(html).not.toContain("Remove");
  });

  it("a movie on a shelf adds Remove last, after a divider", () => {
    const html = menu(7, { 7: { status: "watched", rating: null } });
    expect(html).toMatch(/border-t border-line"><\/div><button[^>]*role="menuitem"[^>]*>(?:(?!<button)[\s\S])*Remove<\/button><\/div>$/);
    expect(html.match(/Remove/g)).toHaveLength(1);
  });

  it("a show adds Stopped watching; the key is the negative id", () => {
    const l = labels(menu(-7));
    expect(l.slice(0, 4)).toHaveLength(4);
    expect(l).toHaveLength(5);
    expect(l[l.length - 1]).toBe("Not interested");
    expect(l.join("|")).toMatch(/Stopped/i);
  });

  it("a show on a shelf has Remove too (it asks whether to clear the episode progress)", () => {
    expect(menu(-7, { [-7]: { status: "watching", rating: null, episodes: 0 } })).toContain("Remove");
  });

  it("the current shelf is checked; a divider sits before Not interested", () => {
    const html = menu(7, { 7: { status: "watching", rating: null } });
    expect(html).toMatch(/aria-checked="true"[^>]*>(?:(?!<button)[\s\S])*Watching/);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/border-t border-line"><\/div><button[^>]*menuitemcheckbox/);
  });

  it("a title already marked Not interested shows its row checked (the next click un-marks); an unmarked one doesn't", () => {
    const marked = render(<Menu id={7} anchor={{} as HTMLElement} align="right" onClose={() => {}} withNotInterested label="Actions" />, {}, true, [7]);
    expect(marked).toMatch(/role="menuitemcheckbox" aria-checked="true"/);
    expect(menu(7)).toMatch(/role="menuitemcheckbox" aria-checked="false"/);
    expect(render(<Menu id={-7} anchor={{} as HTMLElement} align="right" onClose={() => {}} withNotInterested label="Actions" />, {}, true, [-7])).toMatch(/role="menuitemcheckbox" aria-checked="true"/);
  });

  it("the phone sheet's header: small poster, title, 'Movie · year' / 'TV show · year'", () => {
    const m = renderToStaticMarkup(<CardSheetHeader title="Dune" year="2021" posterPath="/d.jpg" media="movie" onClose={() => {}} />);
    expect(m).toContain("Dune");
    expect(m).toContain("Movie · 2021");
    expect(m).toContain("/w185/d.jpg");
    expect(renderToStaticMarkup(<CardSheetHeader title="Severance" year="2022" posterPath={null} media="tv" onClose={() => {}} />)).toContain("TV show · 2022");
  });
});

describe("the ⋯ button and the card", () => {
  it("is a hover-only (fine pointer) menu button, labelled with the title", () => {
    const html = render(<CardActions tmdbId={7} title="Dune" posterPath={null} />);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*aria-label="More actions for Dune"/);
    expect(html).toContain("hidden");
    expect(html).toContain("[@media(hover:hover)_and_(pointer:fine)]:grid");
    expect(html).toContain("group-hover/card:opacity-100");
    expect(html).toContain("group-focus-within/card:opacity-100");
    expect(html).toContain("opacity-0");
    expect(html).not.toContain("role=\"menu\"");
  });

  it("nothing without a TitlesProvider (no account features)", () => {
    expect(renderToStaticMarkup(<CardActions tmdbId={7} title="Dune" posterPath={null} />)).toBe("");
  });

  it("a poster card is marked as a card, the page link is a plain link (a tap opens the page) and the ⋯ sits outside it", () => {
    const html = render(
      <PosterCard id={7} title="Dune" posterPath={null} posterColor={null} trailerKey={null} chipLabel="Today" chipTitle="" scores={null} year="2021" />,
    );
    expect(html).toMatch(/<article data-card="true"/);
    expect(html).toMatch(/<h3[^>]*><a [^>]*href="\/movie\/7"/);
    const link = html.match(/<a [^>]*href="\/movie\/7"[^>]*>[\s\S]*?<\/a>/)![0];
    expect(link).not.toContain("More actions");
    expect(html).toContain("More actions for Dune");
  });

  it("a show card links to /tv and keys its actions to the show", () => {
    const html = render(<PosterCard id={7} media="tv" title="Severance" posterPath={null} posterColor={null} trailerKey={null} chipLabel="TV" chipTitle="" scores={null} />);
    expect(html).toContain('href="/tv/7"');
    expect(html).toContain("More actions for Severance");
  });
});

describe("the card bookmark is a one-tap toggle", () => {
  const btn = (initial: Record<number, ClientTitle> = {}) => render(<CardShelfButton tmdbId={7} title="Dune" />, initial);

  it("not on a shelf: unpressed, tooltip 'Add to Want to watch', not filled; the name is stable", () => {
    const html = btn();
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Save to shelf: Dune"');
    expect(html).toContain('title="Add to Want to watch"');
    expect(html).not.toContain("aria-haspopup");
    expect(html).toContain("opacity-0");
  });

  it("on any shelf: pressed, always visible, filled, tooltip 'Remove from <shelf>'; the name does not flip, the shelf is described", () => {
    for (const [status, label] of [["want_to_watch", "Want to watch"], ["watching", "Watching"], ["watched", "Watched"]] as const) {
      const html = btn({ 7: { status, rating: null } });
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain('aria-label="Save to shelf: Dune"');
      expect(html).not.toContain("Remove from " + label + ": Dune");
      expect(html).toContain(`title="Remove from ${label}"`);
      expect(html).toMatch(new RegExp(`aria-describedby="shelf-on-7"[\\s\\S]*id="shelf-on-7"[^>]*>On ${label}<`));
      expect(html).toContain("bg-white");
      expect(html).not.toContain("opacity-0");
      expect(html).not.toContain("aria-haspopup");
      expect(html).not.toContain("aria-expanded");
    }
    const show = render(<CardShelfButton tmdbId={7} title="Severance" media="tv" />, { [-7]: { status: "stopped", rating: null } });
    expect(show).toContain('title="Remove from Stopped watching"');
    expect(show).toContain("On Stopped watching");
  });

  it("is still hover-only on a mouse and renders nothing without a provider", () => {
    expect(btn()).toContain("[@media(hover:hover)_and_(pointer:fine)]:grid");
    expect(renderToStaticMarkup(<CardShelfButton tmdbId={7} title="Dune" />)).toBe("");
  });

  it("a card carries the toggle and the ⋯ side by side", () => {
    const html = render(<PosterCard id={7} title="Dune" posterPath={null} posterColor={null} trailerKey={null} chipLabel="Today" chipTitle="" scores={null} />, { 7: { status: "watching", rating: null } });
    expect(html).toContain('title="Remove from Watching"');
    expect(html).toContain("More actions for Dune");
  });
});

describe("the page's shelf button", () => {
  const page = (initial: Record<number, ClientTitle> = {}, media: "movie" | "tv" = "movie") => render(<PageShelfButton tmdbId={7} media={media} />, initial);

  it("not on a shelf: 'Want to watch' (unpressed) and the ⌄ menu button", () => {
    const html = page();
    expect(html).toMatch(/aria-pressed="false"[^>]*>(?:(?!<\/button>)[\s\S])*Want to watch/);
    expect(html).toMatch(/aria-haspopup="menu"[^>]*aria-label="Shelves and more"/);
  });

  it("on Want to watch: ✓ label, pressed, 'Remove from Want to watch'; the ⌄ stays", () => {
    const html = page({ 7: { status: "want_to_watch", rating: null } });
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('title="Remove from Want to watch"');
    expect(html).not.toContain('aria-label="Remove from');
    expect(html).toContain("lucide-check");
    expect(html).toContain('aria-label="Shelves and more"');
  });

  it("on another shelf: the label names it, no check, the ⌄ stays; a show on Stopped says so", () => {
    const html = page({ 7: { status: "watching", rating: null } });
    expect(html).toContain('title="Remove from Watching"');
    expect(html).not.toContain("lucide-check");
    expect(html).toContain('aria-label="Shelves and more"');
    expect(page({ [-7]: { status: "stopped", rating: null } }, "tv")).toContain("Stopped watching");
  });
});

describe("Not interested: discovery grids drop the card, everywhere else it stays with its marker", () => {
  const card = (hide: boolean) => <PosterCard id={7} title="Dune" posterPath={null} posterColor={null} trailerKey={null} chipLabel="Today" chipTitle="" scores={null} hideNotInterested={hide} />;

  it("a plain card (lists, Library, profiles, person pages, search, series) stays and shows the Not interested line", () => {
    const html = render(card(false), {}, true, [7]);
    expect(html).toContain("Dune");
    expect(html).toContain("data-not-interested");
  });

  it("a rail cell wrapped in HideWhenNotInterested (More like this) disappears when marked, and is there when not (Undo)", () => {
    const cell = (
      <HideWhenNotInterested tmdbId={7}>
        <li>cell</li>
      </HideWhenNotInterested>
    );
    expect(render(cell, {}, true, [7])).toBe("");
    expect(render(cell, {}, true, [])).toBe("<li>cell</li>");
    expect(render(<HideWhenNotInterested tmdbId={7} media="tv"><li>show</li></HideWhenNotInterested>, {}, true, [7])).toBe("<li>show</li>");
    expect(render(<HideWhenNotInterested tmdbId={7} media="tv"><li>show</li></HideWhenNotInterested>, {}, true, [-7])).toBe("");
    expect(render(cell, {}, false, [])).toBe("<li>cell</li>");
  });
});

describe("the confirm of a one-tap removal on a rated / reviewed title (Menu initialConfirm)", () => {
  const ask = (initial: Record<number, ClientTitle>, initialConfirm = true) => render(<Menu id={7} anchor={{} as HTMLElement} align="right" onClose={() => {}} withNotInterested initialConfirm={initialConfirm} label="Actions" />, initial);

  it("opens already asking: 'This also deletes your rating and review.', Remove, Cancel (and the Remove row is replaced)", () => {
    const html = ask({ 7: { status: "watched", rating: 16 } });
    expect(html).toContain("This also deletes your rating and review.");
    expect(html).toMatch(/>Remove<\/button>/);
    expect(html).toContain("Cancel");
    expect(html).not.toContain('role="menuitem"><svg');
  });

  it("a card that only knows there is a review (hasReview) asks too", () => {
    expect(ask({ 7: { status: "watched", rating: null, hasReview: true } })).toContain("This also deletes your rating and review.");
  });

  it("without initialConfirm the same title shows the plain Remove row (the ⋯ menu asks on click)", () => {
    const html = ask({ 7: { status: "watched", rating: 16 } }, false);
    expect(html).not.toContain("This also deletes");
    expect(html).toContain("Remove");
  });

  it("the confirm needs a title on a shelf", () => {
    expect(ask({})).not.toContain("Cancel");
  });
});
