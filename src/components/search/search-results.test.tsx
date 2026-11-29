import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/search/actions", () => ({ loadMoreSearch: vi.fn(), loadMoreUsers: vi.fn() }));
vi.mock("@/app/friend-actions", () => ({}));

import { SearchResults } from "./search-results";

const tv = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Show ${i + 1}`, year: "2020", posterPath: null }));
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Person ${i + 1}`, profilePath: null, department: "Acting", knownFor: [] }));
const users = (n: number) => Array.from({ length: n }, (_, i) => ({ handle: `fan${i}`, name: `Fan ${i}`, image: null, state: "none" as const }));

const render = (props: Partial<Parameters<typeof SearchResults>[0]> = {}) =>
  renderToStaticMarkup(createElement(SearchResults, { q: "fan", movies: [], moviesMore: false, totalMovies: 0, people: [], peopleMore: false, totalPeople: 0, ...props }));

describe("SearchResults sections", () => {
  it("shows 10 rows per section, each with its own Load more", () => {
    const html = render({ tv: tv(20), tvMore: true, totalTv: 90, people: people(20), peopleMore: true, totalPeople: 50, users: users(10), usersMore: true, totalUsers: 14 });
    expect(html.match(/Show \d+/g)?.filter((s, i, a) => a.indexOf(s) === i)).toHaveLength(10);
    expect(html.match(/Person \d+/g)?.filter((s, i, a) => a.indexOf(s) === i)).toHaveLength(10);
    expect(html.match(/@fan\d/g)).toHaveLength(10);
    for (const label of ["Load more shows", "Load more people", "Load more users"]) expect(html).toContain(label);
    expect(html).toContain("Matinee users");
    expect(html).toContain(">People<"); // TMDB people stay a separate section
  });

  it("a section with 10 or fewer and nothing more has no button; users show name, @handle and Add friend", () => {
    const html = render({ users: users(3), totalUsers: 3 });
    expect(html).not.toContain("Load more");
    expect(html).toContain("@fan0");
    expect(html).toContain("Fan 0");
    expect(html).toContain("Add friend");
    expect(html).toContain('href="/u/fan0"');
  });

  it("no users (signed out, or none found) means no Matinee users section", () => {
    expect(render({ tv: tv(2), totalTv: 2 })).not.toContain("Matinee users");
  });

  it("the users section leads for an @handle search, and follows the other sections otherwise", () => {
    const base = { tv: tv(2), totalTv: 2, users: users(1), totalUsers: 1 };
    const lead = render({ ...base, usersFirst: true });
    expect(lead.indexOf("Matinee users")).toBeLessThan(lead.indexOf("TV shows"));
    const end = render(base);
    expect(end.indexOf("Matinee users")).toBeGreaterThan(end.indexOf("TV shows"));
  });
});
