import { describe, expect, it } from "vitest";
import { formatClock, iosVersions, LAB_REDIRECT_PATH, LAB_SITE, LAB_TESTS, matchingDisplayModes, parseLog, pushLog } from "./link-lab";

describe("link lab tests", () => {
  it("numbers are 1..n, unique and in order", () => {
    expect(LAB_TESTS.map((t) => t.id)).toEqual(LAB_TESTS.map((_, i) => i + 1));
  });
  it("covers every navigation method the brief asks for", () => {
    const methods = new Set(LAB_TESTS.map((t) => t.method));
    for (const m of ["a", "a-blank", "a-blank-noopener", "location-href", "location-assign", "window-open", "form-get", "a-redirect", "location-href-redirect", "a-x-safari"]) expect(methods.has(m as never)).toBe(true);
  });
  it("every destination is an https site we don't own, our harmless redirect, or the x-safari handoff", () => {
    for (const t of LAB_TESTS) {
      if (t.method === "a-redirect" || t.method === "location-href-redirect") expect(t.url).toBe(LAB_REDIRECT_PATH);
      else if (t.method === "a-x-safari") expect(t.url).toBe(`x-safari-${LAB_SITE}`);
      else expect(t.url).toMatch(/^https:\/\/[a-z0-9.-]+\//);
    }
  });
  it("includes the real failures (TMDB, Google), Tier's domain and the IMDb control", () => {
    const urls = LAB_TESTS.map((t) => t.url);
    expect(urls).toEqual(expect.arrayContaining(["https://www.themoviedb.org/", "https://accounts.google.com/", "https://music-tier.vercel.app/", "https://www.imdb.com/"]));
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
