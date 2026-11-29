import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "5.5.5.5" }) }));
const searchUsers = vi.fn();
vi.mock("@/lib/friends", () => ({ USER_SEARCH_MAX_OFFSET: 200, USER_SEARCH_PAGE: 10, searchUsers: (...a: unknown[]) => searchUsers(...a) }));
const session = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: () => session() }));
vi.mock("@/lib/tmdb-search", () => ({}));
vi.mock("@/lib/search-cards", () => ({}));

import { loadMoreUsers } from "./actions";

describe("loadMoreUsers", () => {
  beforeEach(() => {
    searchUsers.mockReset();
    session.mockReset();
  });

  it("signed out or a bad query / offset returns nothing and searches nothing", async () => {
    session.mockResolvedValue(null);
    expect(await loadMoreUsers("ada", 10)).toEqual({ users: [], hasMore: false });
    session.mockResolvedValue({ id: "me" });
    for (const [q, o] of [["a", 10], ["ada", 0], ["ada", -5], ["ada", 1.5 + 200], ["ada", Number.NaN], ["ada", 5000]] as const) expect(await loadMoreUsers(q, o), `${q} ${o}`).toEqual({ users: [], hasMore: false });
    expect(searchUsers).not.toHaveBeenCalled();
  });

  it("signed in: the next 10 from the offset, as the session user", async () => {
    session.mockResolvedValue({ id: "me" });
    searchUsers.mockResolvedValue({ users: [{ handle: "ada_h", name: "Ada", image: null, state: "none" }], total: 11, hasMore: false });
    expect(await loadMoreUsers("  ada ", 10)).toEqual({ users: [{ handle: "ada_h", name: "Ada", image: null, state: "none" }], hasMore: false });
    expect(searchUsers).toHaveBeenCalledWith({}, "me", "ada", { limit: 10, offset: 10 });
  });
});
