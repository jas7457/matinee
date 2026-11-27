import { describe, expect, it } from "vitest";
import { canOpenInSafari, iosMajorVersion, isIosDevice, isIosStandalone, linkUrl, safariUrl, safariUrlForLink, signInPath, type IosEnv } from "./ios-safari";

const UA = {
  iphone17: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  iphone18: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  iphone16: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  iphone16safari: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.7 Mobile/15E148 Safari/604.1",
  ipadOld: "Mozilla/5.0 (iPad; CPU OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  ipadDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};
const env = (ua: string, standalone = true, maxTouchPoints = 5): IosEnv => ({ ua, standalone, maxTouchPoints });
const base = { href: "https://matinee-topaz.vercel.app/movie/1?x=1", origin: "https://matinee-topaz.vercel.app" };

describe("iOS detection", () => {
  it("iPhone, iPad and iPadOS-as-Mac are iOS; a real Mac, Android and Windows are not", () => {
    expect(isIosDevice(env(UA.iphone17))).toBe(true);
    expect(isIosDevice(env(UA.ipadOld))).toBe(true);
    expect(isIosDevice(env(UA.ipadDesktop, true, 5))).toBe(true);
    expect(isIosDevice(env(UA.mac, true, 0))).toBe(false);
    expect(isIosDevice(env(UA.android))).toBe(false);
    expect(isIosDevice(env(UA.windows, true, 0))).toBe(false);
  });
  it("reads the iOS major version", () => {
    expect(iosMajorVersion(UA.iphone17)).toBe(17);
    expect(iosMajorVersion(UA.iphone18)).toBe(18);
    expect(iosMajorVersion(UA.iphone16)).toBe(16);
    expect(iosMajorVersion(UA.ipadOld)).toBe(15);
    expect(iosMajorVersion(UA.ipadDesktop)).toBeNull(); // frozen "Mac OS X 10_15_7"
    expect(iosMajorVersion(UA.android)).toBeNull();
  });
  it("standalone iOS = installed app on iOS only", () => {
    expect(isIosStandalone(env(UA.iphone18))).toBe(true);
    expect(isIosStandalone(env(UA.iphone18, false))).toBe(false); // a Safari / Chrome tab
    expect(isIosStandalone(env(UA.android))).toBe(false); // installed Android PWA
    expect(isIosStandalone(env(UA.mac, true, 0))).toBe(false); // a desktop PWA
  });
  it("x-safari needs the installed app on iOS 17+; older iOS keeps the normal behavior", () => {
    expect(canOpenInSafari(env(UA.iphone17))).toBe(true);
    expect(canOpenInSafari(env(UA.iphone18))).toBe(true);
    expect(canOpenInSafari(env(UA.ipadDesktop))).toBe(true);
    expect(canOpenInSafari(env(UA.iphone16))).toBe(false);
    expect(canOpenInSafari(env(UA.ipadOld))).toBe(false);
    expect(canOpenInSafari(env(UA.iphone18, false))).toBe(false);
    expect(canOpenInSafari(env(UA.android))).toBe(false);
    expect(canOpenInSafari(env(UA.windows, true, 0))).toBe(false);
    expect(canOpenInSafari({ ...env(UA.iphone18), secure: false })).toBe(false); // plain http (local dev): no x-safari-http scheme
  });
});

describe("link rewriting", () => {
  it("https → the x-safari-https scheme, everything else untouched (there is no x-safari-http)", () => {
    expect(safariUrl("https://www.imdb.com/title/tt0111161/?a=1#x")).toBe("x-safari-https://www.imdb.com/title/tt0111161/?a=1#x");
    for (const v of ["http://example.com/", "mailto:a@b.c", "tel:+1", "javascript:alert(1)", "x-safari-https://a.b/", "netflix://title/1", "", "not a url"]) expect(safariUrl(v)).toBeNull();
  });
  it("out-of-scope links are rewritten; in-scope (same origin, relative, hash) never", () => {
    expect(safariUrlForLink("https://accounts.google.com/o/oauth2/v2/auth?client_id=1&state=a%2Fb", base)).toBe("x-safari-https://accounts.google.com/o/oauth2/v2/auth?client_id=1&state=a%2Fb");
    expect(safariUrlForLink("https://www.netflix.com/title/80100172", base)).toBe("x-safari-https://www.netflix.com/title/80100172");
    expect(safariUrlForLink("/movie/2", base)).toBeNull();
    expect(safariUrlForLink("#top", base)).toBeNull();
    expect(safariUrlForLink("https://matinee-topaz.vercel.app/tv", base)).toBeNull();
    expect(safariUrlForLink("http://plain.example/", base)).toBeNull();
    expect(safariUrlForLink("mailto:me@example.com", base)).toBeNull();
    expect(safariUrlForLink("tel:123", base)).toBeNull();
    expect(safariUrlForLink("javascript:void(0)", base)).toBeNull();
    expect(safariUrlForLink("https://evil.example/?u=https://matinee-topaz.vercel.app", base)).toBe("x-safari-https://evil.example/?u=https://matinee-topaz.vercel.app");
  });
});

describe("sign-in path", () => {
  it("the installed iOS 17+ app signs in through Safari; every other place keeps the normal redirect flow", () => {
    expect(signInPath(env(UA.iphone18))).toBe("handoff");
    expect(signInPath(env(UA.iphone17))).toBe("handoff");
    expect(signInPath(env(UA.iphone16))).toBe("oauth"); // no x-safari: today's flow + the manual fallback link
    expect(signInPath(env(UA.iphone18, false))).toBe("oauth"); // Safari / Chrome tab on the phone
    expect(signInPath(env(UA.android))).toBe("oauth");
    expect(signInPath(env(UA.windows, true, 0))).toBe("oauth");
    expect(signInPath(env(UA.mac, false, 0))).toBe("oauth");
  });
  it("the Safari page URL carries only the one-time code", () => {
    expect(linkUrl("https://matinee-topaz.vercel.app", "ABCD-EFGH")).toBe("https://matinee-topaz.vercel.app/link?code=ABCD-EFGH");
    expect(safariUrl(linkUrl("https://matinee-topaz.vercel.app", "ABCD-EFGH"))).toBe("x-safari-https://matinee-topaz.vercel.app/link?code=ABCD-EFGH");
  });
});
