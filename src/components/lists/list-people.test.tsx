import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ListCard, ListPerson } from "@/lib/lists";
import { ListRow } from "./list-ui";
import { AVATAR_CAP, AvatarStack, ListPeople, PersonRow } from "./list-people";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/list-actions", () => ({ deleteListAction: async () => ({ ok: true }), leaveListAction: async () => ({ ok: true }) }));

const person = (n: number, over: Partial<ListPerson> = {}): ListPerson => ({ handle: `user${n}`, name: `User ${n}`, image: null, ...over });
const many = (n: number) => Array.from({ length: n }, (_, i) => person(i + 1));
const faces = (html: string) => (html.match(/border-bg/g) ?? []).length - (html.includes("data-more") ? 1 : 0);

describe("collaborator avatars", () => {
  it(`show at most ${AVATAR_CAP} faces, then +N for the rest`, () => {
    const four = renderToStaticMarkup(createElement(AvatarStack, { people: many(4) }));
    expect(faces(four)).toBe(4);
    expect(four).not.toContain("data-more");
    const seven = renderToStaticMarkup(createElement(AvatarStack, { people: many(7) }));
    expect(faces(seven)).toBe(4);
    expect(seven).toMatch(/data-more[^>]*>\s*\+3</);
    const five = renderToStaticMarkup(createElement(AvatarStack, { people: many(5) }));
    expect(five).toMatch(/data-more[^>]*>\s*\+1</);
    expect(renderToStaticMarkup(createElement(AvatarStack, { people: many(2) }))).not.toContain("data-more");
    expect(faces(renderToStaticMarkup(createElement(AvatarStack, { people: many(30), cap: 3 })))).toBe(3);
  });

  it("the owner alone is plain 'by Name' with a profile link and no button", () => {
    const html = renderToStaticMarkup(createElement(ListPeople, { owner: person(1), collaborators: [] }));
    expect(html).toContain('href="/u/user1"');
    expect(html).toContain("by");
    expect(html).not.toContain("<button");
  });

  it("with collaborators the cluster is one button naming the count (the people open in a dialog, not in the page)", () => {
    const html = renderToStaticMarkup(createElement(ListPeople, { owner: person(1), collaborators: many(6).slice(1) }));
    expect(html).toContain("<button");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("People on this list: 6");
    expect(html).toContain("+ 5 collaborators");
    expect(html).toContain("+2"); // 6 people, 4 faces
    expect(html).not.toContain("@user3"); // the roster only renders when opened
    expect(renderToStaticMarkup(createElement(ListPeople, { owner: person(1), collaborators: [person(2)] }))).toContain("+ 1 collaborator<");
  });

  it("a person row shows avatar, name and @handle linking to the profile; names are text, never HTML; no handle = no link", () => {
    const html = renderToStaticMarkup(createElement(PersonRow, { p: person(2, { name: "<img src=x onerror=alert(1)>" }), note: "Collaborator" }));
    expect(html).toContain('href="/u/user2"');
    expect(html).toContain("@user2");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("Collaborator");
    const none = renderToStaticMarkup(createElement(PersonRow, { p: person(3, { handle: null }) }));
    expect(none).not.toContain("href=");
  });
});

describe("the Library's lists get a ⋯ menu", () => {
  const card = (over: Partial<ListCard> = {}): ListCard => ({ slug: "abcdefghij", name: "Friday", description: "", ranked: false, visibility: "invited", collaborative: false, coverMovieId: null, coverMediaType: "movie", updatedAt: new Date(), itemCount: 3, posters: [], coverBackdrop: null, owner: person(1), role: "owner", ...over });
  it("manage adds the menu button to the row (a sibling of the link, so a tap doesn't open the list); profiles don't get it", () => {
    const withMenu = renderToStaticMarkup(createElement(ListRow, { l: card(), manage: true }));
    expect(withMenu).toContain('aria-label="More for Friday"');
    expect(withMenu).toContain("Specific friends");
    expect(withMenu).toContain("size-11"); // 44px target on phones
    const link = withMenu.match(/<a [^>]*>[\s\S]*?<\/a>/)![0];
    expect(link).not.toContain("<button");
    expect(renderToStaticMarkup(createElement(ListRow, { l: card() }))).not.toContain("<button");
  });
});

describe("accessible names", () => {
  it("the people button's aria-label contains its visible text (WCAG 2.5.3)", () => {
    const html = renderToStaticMarkup(createElement(ListPeople, { owner: person(1), collaborators: many(6).slice(1) }));
    const label = html.match(/aria-label="([^"]*)"/)![1];
    expect(label).toContain("by User 1 + 5 collaborators");
    expect(label).toMatch(/People on this list: 6/);
  });
  it("the visibility radio group is labelled by a per-instance id, not a fixed one", async () => {
    const { VisibilityPicker } = await import("./list-form");
    const html = renderToStaticMarkup(createElement("div", null, createElement(VisibilityPicker, { value: "private", onChange: () => {} }), createElement(VisibilityPicker, { value: "public", onChange: () => {} })));
    expect(html).not.toContain('id="vis-label"');
    const ids = [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    for (const id of ids) expect(html).toContain(`id="${id}"`);
  });
});
