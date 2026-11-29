import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
const searchUsers = vi.fn();
vi.mock("@/lib/friends", () => ({ searchUsers: (...a: unknown[]) => searchUsers(...a) }));
const session = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: () => session() }));

import { GET } from "./route";

const call = (qs: string, ip = "7.7.7.7") => GET(new Request(`http://localhost/api/search/users${qs}`, { headers: { "x-forwarded-for": ip } }));

describe("GET /api/search/users", () => {
  beforeEach(() => {
    searchUsers.mockReset();
    session.mockReset();
  });

  it("validates the query (400) before touching the session or the database", async () => {
    for (const qs of ["", "?q=", "?q=a", `?q=${"x".repeat(81)}`]) expect((await call(qs, `ip-${qs}`)).status, qs).toBe(400);
    expect(session).not.toHaveBeenCalled();
    expect(searchUsers).not.toHaveBeenCalled();
  });

  it("signed out: an empty list, never a search; never cacheable", async () => {
    session.mockResolvedValue(null);
    const res = await call("?q=ada", "ip-out");
    expect(await res.json()).toEqual({ users: [], signedIn: false });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(searchUsers).not.toHaveBeenCalled();
  });

  it("signed in: searches as the session user (3 rows) and returns only handle, name and image", async () => {
    session.mockResolvedValue({ id: "me", name: "Me", email: "me@secret.example", image: null });
    searchUsers.mockResolvedValue({ users: [{ handle: "ada_h", name: "Ada", image: null, state: "none", email: "leak@secret.example", id: "x" }], total: 1, hasMore: false });
    const res = await call("?q=ada&userId=other", "ip-in");
    expect(searchUsers).toHaveBeenCalledWith({}, "me", "ada", { limit: 3 });
    const body = await res.json();
    expect(body).toEqual({ users: [{ handle: "ada_h", name: "Ada", image: null }], signedIn: true });
    expect(JSON.stringify(body)).not.toContain("secret.example");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("limits requests per IP (429) and answers 502 when the search fails", async () => {
    session.mockResolvedValue({ id: "me", name: "Me", email: "m@x", image: null });
    searchUsers.mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call("?q=ada", "ip-fail")).status).toBe(502);
    let last = 0;
    for (let i = 0; i < 70; i++) last = (await call("?q=ada", "ip-flood")).status;
    expect(last).toBe(429);
  });
});
