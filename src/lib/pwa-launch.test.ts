import { describe, expect, it } from "vitest";
import { launchRedirect } from "./pwa-launch";

describe("launchRedirect (installed app opened onto a sign-in leftover)", () => {
  const base = { standalone: true, pathname: "/sign-in", search: "?error=1&next=%2F", attempted: false };
  it("a fresh app process on a stale sign-in error goes home", () => {
    expect(launchRedirect(base)).toBe("/");
  });
  it("not while the person is signing in (the sign-in screen set the attempt flag)", () => {
    expect(launchRedirect({ ...base, attempted: true })).toBeNull();
  });
  it("normal browsers are never redirected", () => {
    expect(launchRedirect({ ...base, standalone: false })).toBeNull();
  });
  it("other pages, and the sign-in page without an error, are left alone", () => {
    expect(launchRedirect({ ...base, search: "?next=%2Flibrary" })).toBeNull();
    expect(launchRedirect({ ...base, pathname: "/library" })).toBeNull();
    expect(launchRedirect({ ...base, pathname: "/link", search: "?error=1" })).toBeNull();
  });
});
