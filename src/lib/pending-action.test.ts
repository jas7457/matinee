import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addListDo, JOIN, parseAddList, parseJoin, parseSaveView, parseTitleAction, PENDING_KEY, PENDING_TTL_MS, readPendingFromHref, SAVE_VIEW, signInHref, startPending, takePending } from "./pending-action";
import { parsePendingNotify, parsePendingSeasonAction } from "./tv-ui";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const NONCE = "0123456789abcdef01234567";

describe("?do= replay needs the nonce this tab stored", () => {
  it("the normal flow: start → back from sign-in → replayed once, then consumed", () => {
    const store = memory();
    const param = startPending("ni.on.-123", store, 1000);
    expect(param).toMatch(/^ni\.on\.-123\.[a-f0-9]{24}$/);
    const r = takePending(param, store, 1000 + 60_000);
    expect(r).toEqual({ ours: true, action: { verb: "ni", arg: "on", id: -123 } });
    expect(store.m.has(PENDING_KEY)).toBe(false);
    // the same URL again (reload, back button) does nothing
    expect(takePending(param, store, 1000 + 61_000)).toEqual({ ours: true, action: null });
  });

  it("a crafted or old link without a nonce is recognised (to be removed from the URL) but never replayed", () => {
    const store = memory();
    for (const bad of ["ni.on.123", "status.remove.5", "status.watched.9", "rate.20.9", "review.0.9"]) {
      expect(takePending(bad, store)).toEqual({ ours: true, action: null });
    }
    // not even with a stored record of a different action
    startPending("ni.off.7", store, 1000, NONCE);
    expect(takePending("ni.on.7", store, 1000)).toEqual({ ours: true, action: null });
    expect(store.m.has(PENDING_KEY)).toBe(true); // the real one is still waiting
  });

  it("a guessed or wrong nonce, a different action under the right nonce, and an empty store don't replay", () => {
    const store = memory();
    startPending("status.remove.5", store, 1000, NONCE);
    expect(takePending(`status.remove.5.${"f".repeat(24)}`, store, 1000).action).toBeNull();
    expect(takePending(`status.watched.5.${NONCE}`, store, 1000).action).toBeNull(); // nonce right, action swapped
    expect(takePending(`status.remove.6.${NONCE}`, store, 1000).action).toBeNull(); // title swapped
    expect(takePending(`status.remove.5.${NONCE}`, memory(), 1000).action).toBeNull(); // another tab / browser: nothing stored
    expect(takePending(`status.remove.5.${NONCE}`, null, 1000).action).toBeNull();
    expect(takePending(`status.remove.5.${NONCE}`, store, 1000).action).toEqual({ verb: "status", arg: "remove", id: 5 });
  });

  it("expires after the TTL", () => {
    const store = memory();
    startPending("ni.on.1", store, 0, NONCE);
    expect(takePending(`ni.on.1.${NONCE}`, store, PENDING_TTL_MS + 1).action).toBeNull();
  });

  it("things that are not ours are left alone; blocked storage never throws", () => {
    expect(takePending(null, memory())).toEqual({ ours: false, action: null });
    expect(takePending("join", memory())).toEqual({ ours: false, action: null });
    expect(takePending("ep.2.5", memory())).toEqual({ ours: false, action: null });
    const blocked = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
    expect(() => startPending("ni.on.1", blocked)).not.toThrow();
    expect(takePending(`ni.on.1.${NONCE}`, blocked)).toEqual({ ours: true, action: null });
  });
});

/* ───────────── every site that replays a `do=`: nonce required, consumed once, URL cleaned ───────────── */

type Site = { name: string; action: string; page: string; parse: (a: string) => unknown };
const SITES: Site[] = [
  { name: "TitlesProvider: status", action: "status.watched.123", page: "/movie/123", parse: parseTitleAction },
  { name: "TitlesProvider: ni (TV key)", action: "ni.on.-55", page: "/tv/55", parse: parseTitleAction },
  { name: "season list: episode", action: "ep.2.5", page: "/tv/55?season=2", parse: parsePendingSeasonAction },
  { name: "season list: whole season", action: "season.2", page: "/tv/55?season=2", parse: parsePendingSeasonAction },
  { name: "season list: rate episode", action: "rate-ep.2.5.16", page: "/tv/55", parse: parsePendingSeasonAction },
  { name: "season list: review season", action: "review-season.2", page: "/tv/55", parse: parsePendingSeasonAction },
  { name: "notify bell", action: "notify.seasons", page: "/tv/55", parse: parsePendingNotify },
  { name: "list join", action: JOIN, page: "/l/movie-night?k=abc123", parse: parseJoin },
  { name: "add to list (movie)", action: addListDo(123), page: "/movie/123", parse: parseAddList(123) },
  { name: "add to list (TV key)", action: addListDo(-55), page: "/tv/55", parse: parseAddList(-55) },
  { name: "saved views", action: SAVE_VIEW, page: "/?genre=18&sort=imdb", parse: parseSaveView },
];
const hrefOf = (page: string, doValue: string) => `${page}${page.includes("?") ? "&" : "?"}do=${doValue}`;

describe.each(SITES)("$name", ({ action, page, parse }) => {
  it("sign-in link carries the nonce; back from sign-in the action replays once and the URL is clean", () => {
    const store = memory();
    const next = decodeURIComponent(signInHref(action, new URL(page, "https://x.test"), store, 5000).replace("/sign-in?next=", ""));
    const doValue = new URL(next, "https://x.test").searchParams.get("do")!;
    expect(doValue).toMatch(new RegExp(`^${action.replace(/[.]/g, "\\.")}\\.[a-f0-9]{24}$`));
    expect(next.replace(/[?&]do=[^&]+/, "")).toBe(page.replace(/[?&]do=[^&]+/, "")); // everything else on the page is kept
    const first = readPendingFromHref(next, store, parse, 5000 + 90_000);
    expect(first.ours).toBe(true);
    expect(first.action).toEqual(parse(action));
    expect(first.action).not.toBeNull();
    expect(first.cleanUrl).not.toContain("do=");
    expect(first.cleanUrl).toBe(next.replace(/[?&]do=[^&]+/, "").replace(/^([^?]*)&/, "$1?"));
    // the second time (reload / back button) nothing replays, but the leftover is cleaned again
    const second = readPendingFromHref(next, store, parse, 5000 + 91_000);
    expect(second).toMatchObject({ ours: true, action: null });
    expect(second.cleanUrl).not.toContain("do=");
  });

  it("no nonce (a crafted link, the Safari handoff, another browser): nothing replays, no error, URL cleaned", () => {
    const store = memory();
    const r = readPendingFromHref(hrefOf(page, action), store, parse);
    expect(r).toMatchObject({ ours: true, action: null });
    expect(r.cleanUrl).not.toContain("do=");
    // a stored record of this very action doesn't make a nonce-less link valid
    startPending(action, store, 1000, NONCE);
    expect(readPendingFromHref(hrefOf(page, action), store, parse, 1000).action).toBeNull();
    expect(store.m.has(PENDING_KEY)).toBe(true);
  });

  it("a nonce nobody stored, an expired one, or blocked storage: nothing replays", () => {
    expect(readPendingFromHref(hrefOf(page, `${action}.${NONCE}`), memory(), parse).action).toBeNull();
    expect(readPendingFromHref(hrefOf(page, `${action}.${NONCE}`), null, parse).action).toBeNull();
    const store = memory();
    startPending(action, store, 0, NONCE);
    expect(readPendingFromHref(hrefOf(page, `${action}.${NONCE}`), store, parse, PENDING_TTL_MS + 1).action).toBeNull();
  });

  it("an URL without `do`, or with another site's action, is left alone (not ours, nothing consumed)", () => {
    const store = memory();
    startPending(action, store, 1000, NONCE);
    expect(readPendingFromHref(page, store, parse, 1000)).toEqual({ ours: false, action: null, cleanUrl: null });
    expect(readPendingFromHref(hrefOf(page, `bogus.1.2.${NONCE}`), store, parse, 1000)).toEqual({ ours: false, action: null, cleanUrl: null });
    expect(store.m.has(PENDING_KEY)).toBe(true);
  });
});

describe("one stored record, several readers on the same page", () => {
  it("a site only consumes its own action: the season list's check-off is not eaten by the bell or the titles provider", () => {
    const store = memory();
    const doValue = startPending("ep.2.5", store, 0, NONCE);
    const href = hrefOf("/tv/55", doValue);
    expect(readPendingFromHref(href, store, parseTitleAction, 1000)).toMatchObject({ ours: false });
    expect(readPendingFromHref(href, store, parsePendingNotify, 1000)).toMatchObject({ ours: false });
    expect(readPendingFromHref(href, store, parseAddList(55), 1000)).toMatchObject({ ours: false });
    expect(readPendingFromHref(href, store, parsePendingSeasonAction, 1000).action).toEqual({ verb: "ep", season: 2, episode: 5 });
  });
  it("the add-to-list picker of another title doesn't take this title's action", () => {
    const store = memory();
    const href = hrefOf("/", startPending(addListDo(7), store, 0, NONCE));
    expect(readPendingFromHref(href, store, parseAddList(8), 1000)).toMatchObject({ ours: false, action: null });
    expect(readPendingFromHref(href, store, parseAddList(7), 1000).action).toBe(addListDo(7));
  });
  it("a different action in the same tab replaces the pending one (only the latest sign-in click counts)", () => {
    const store = memory();
    const old = startPending("join", store, 0, NONCE);
    startPending("saveview", store, 10, "f".repeat(24));
    expect(readPendingFromHref(hrefOf("/l/x", old), store, parseJoin, 20).action).toBeNull();
  });
  it("the hash and other params survive the cleanup", () => {
    const store = memory();
    const href = `/tv/55?season=2&do=${startPending("season.2", store, 0, NONCE)}#seasons`;
    expect(readPendingFromHref(href, store, parsePendingSeasonAction, 1).cleanUrl).toBe("/tv/55?season=2#seasons");
  });
});

describe("guard: every reader of `do` goes through the shared helper", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
  it("no other code reads, sets or strips the `do` search param", () => {
    const offenders = files("src").filter((p) => !p.endsWith("pending-action.ts") && /searchParams\.(get|set|delete|has)\(\s*["'`]do["'`]/.test(readFileSync(p, "utf8")));
    expect(offenders).toEqual([]);
  });
});
