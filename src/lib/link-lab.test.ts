import { describe, expect, it } from "vitest";
import { formatClock, iosVersions, demoAuthorizeUrl, LAB_REDIRECT_PATH, LAB_TARGET, LAB_TESTS, LETTERBOXD_URL, matchingDisplayModes, parseLog, pushLog } from "./link-lab";

describe("link lab tests", () => {
  it("ids are the letters A..L, unique and in order", () => {
    expect(LAB_TESTS.map((t) => t.id).join("")).toBe("ABCDEFGHIJKL");
  });
  it("covers every navigation method the owner asked for, all to a real site (never example.com)", () => {
    const methods = new Set(LAB_TESTS.map((t) => t.method));
    for (const m of ["a", "a-blank", "a-blank-noopener-noreferrer", "a-noopener-noreferrer", "location-href", "window-open", "a-redirect", "real-sign-in", "a-oauth", "a-x-safari"]) expect(methods.has(m as never)).toBe(true);
    expect(JSON.stringify(LAB_TESTS)).not.toContain("example.com");
  });
  it("destinations: TMDB for the method tests, our redirect, the real sign-in path, the x-safari handoff, Letterboxd and IMDb", () => {
    const by = Object.fromEntries(LAB_TESTS.map((t) => [t.id, t]));
    for (const id of ["A", "B", "C", "D", "E", "F"]) expect(by[id].url).toBe(LAB_TARGET);
    expect(by.G.url).toBe(LAB_REDIRECT_PATH);
    expect(by.H.url).toBe("/auth/start/google?next=%2Fdebug%2Fpwa");
    expect(by.J.url).toBe(`x-safari-${LAB_TARGET}`);
    expect(by.K.url).toBe(LETTERBOXD_URL);
    expect(by.L.url).toBe("https://www.imdb.com/");
  });
});

describe("demoAuthorizeUrl", () => {
  it("is a Google authorize URL with our callback and no secret, or null when Google isn't configured", () => {
    expect(demoAuthorizeUrl(undefined, "https://x.test")).toBeNull();
    const u = new URL(demoAuthorizeUrl("cid.apps.googleusercontent.com", "https://x.test")!);
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("client_id")).toBe("cid.apps.googleusercontent.com");
    expect(u.searchParams.get("redirect_uri")).toBe("https://x.test/api/auth/callback/google");
    expect(u.searchParams.get("scope")).toBe("email profile openid");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.has("client_secret")).toBe(false);
  });
});

describe("environment helpers", () => {
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
  it("reads the frozen OS version and Safari's own version", () => {
    expect(iosVersions(ua)).toEqual({ osInUa: "18.6", safari: "26.1" });
    expect(iosVersions("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toEqual({ osInUa: null, safari: null });
  });
  it("lists the display modes that match", () => {
    expect(matchingDisplayModes((q) => q === "(display-mode: standalone)")).toEqual(["standalone"]);
    expect(matchingDisplayModes(() => false)).toEqual([]);
  });
});

describe("log", () => {
  it("keeps the newest entries", () => {
    let log = pushLog([], "a", 1, 3);
    for (const m of ["b", "c", "d"]) log = pushLog(log, m, 2, 3);
    expect(log.map((l) => l.msg)).toEqual(["b", "c", "d"]);
  });
  it("parses stored JSON defensively", () => {
    expect(parseLog(null)).toEqual([]);
    expect(parseLog("not json")).toEqual([]);
    expect(parseLog('{"a":1}')).toEqual([]);
    expect(parseLog('[{"t":1,"msg":"x"},{"t":"no"},null]')).toEqual([{ t: 1, msg: "x" }]);
  });
  it("formats the clock as hh:mm:ss", () => {
    expect(formatClock(new Date(2026, 0, 1, 3, 4, 5).getTime())).toBe("03:04:05");
  });
});
