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
import { Menu } from "./shelf-menu";
import { type ClientTitle, TitlesProvider } from "./titles-provider";

const render = (node: React.ReactNode, initial: Record<number, ClientTitle> = {}, signedIn = true) => renderToStaticMarkup(<TitlesProvider initial={initial} signedIn={signedIn}>{node}</TitlesProvider>);
const menu = (id: number, initial: Record<number, ClientTitle> = {}) => render(<Menu id={id} anchor={{} as HTMLElement} align="right" onClose={() => {}} withNotInterested withRemove={false} label="Actions" />, initial);
const labels = (html: string) => [...html.matchAll(/<span class="flex-1">([^<]*)<\/span>/g)].map((m) => m[1]);

describe("the quick-actions menu items", () => {
  it("a movie: Want to watch · Watching · Watched · Not interested (no Stopped, no Remove)", () => {
    const html = menu(7);
    expect(labels(html)).toEqual(["Want to watch", "Watching", "Watched", "Not interested"]);
    expect(html).not.toContain("Remove");
  });

  it("a show adds Stopped watching; the key is the negative id", () => {
    const l = labels(menu(-7));
    expect(l.slice(0, 4)).toHaveLength(4);
    expect(l).toHaveLength(5);
    expect(l[l.length - 1]).toBe("Not interested");
    expect(l.join("|")).toMatch(/Stopped/i);
  });

  it("the current shelf is checked; a divider sits before Not interested", () => {
    const html = menu(7, { 7: { status: "watching", rating: null } });
    expect(html).toMatch(/aria-checked="true"[^>]*>(?:(?!<button)[\s\S])*Watching/);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/border-t border-line"><\/div><button[^>]*menuitemcheckbox/);
  });

  it("a title already marked Not interested shows its row checked (the next click un-marks)", () => {
    const html = render(<Menu id={7} anchor={{} as HTMLElement} align="right" onClose={() => {}} withNotInterested withRemove={false} label="Actions" />, {}, true);
    expect(html).toMatch(/role="menuitemcheckbox" aria-checked="false"/);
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
