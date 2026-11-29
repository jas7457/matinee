import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { departureHref, departureParts, departurePushBody, departureWhen, fmtLeaveDate, serviceLabel } from "../lib/departures";
import { addDays, todayUS } from "../lib/format";
import { listNotifications } from "../lib/notifications";
import { setNotificationPref } from "../lib/notification-prefs";
import { pushPayload } from "../lib/push-payload";
import { SaRateLimitError, type SaChange, type SaChangesPage } from "../lib/streaming-availability";
import { makeDb, mkShow, mkUser } from "../test/tv-helpers";
import { SYNC_CONFIG } from "./config";
import {
  catalogsFor,
  departureCallsThisMonth,
  departuresReserve,
  leavingOn,
  notifyDepartures,
  parseTmdbRef,
  runDeparturesSweep,
  runDeparturesSync,
  toDepartures,
  upsertDepartures,
  type DepartureRow,
} from "./departures";
import { runLinksSync } from "./links";
import { pruneDepartures } from "./retention";
import type { SyncDb } from "./run";
import movieFixture from "./__fixtures__/changes-movies.json";
import seriesFixture from "./__fixtures__/changes-series.json";

const { notifications, titleDepartures, userTitles, syncState, movies, shows, notificationPrefs, user } = schema;
// The fixtures are real `changes` pages (trimmed): movie and series departures on Dec 7 to 9, 2026.
const NOW = new Date("2026-12-01T15:00:00Z");
const page = (f: unknown) => f as unknown as SaChangesPage;
const DAY = 86_400_000;

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("departures");
});
beforeEach(async () => {
  for (const t of [notifications, notificationPrefs, titleDepartures, userTitles, syncState, movies, shows, user]) await db.delete(t);
  vi.unstubAllEnvs();
});
afterEach(() => vi.unstubAllGlobals());

const shelve = (userId: string, mediaType: "movie" | "tv", tmdbId: number, status: "want_to_watch" | "watching" | "watched" | "stopped" = "want_to_watch") =>
  db.insert(userTitles).values({ userId, mediaType, tmdbId, status, availableAtAdd: true });
const state = async (key = "departures") => (await db.select().from(syncState).where(eq(syncState.key, key)))[0]?.value as Record<string, unknown> | undefined;
const rowsOf = async () => (await db.select().from(titleDepartures)).sort((a, b) => a.mediaType.localeCompare(b.mediaType) || a.tmdbId - b.tmdbId || a.serviceKey.localeCompare(b.serviceKey));

/** A fake API: serves the fixtures (movies, then series), records each request. */
function fakeApi(over: { movie?: SaChangesPage; series?: SaChangesPage } = {}) {
  const calls: { showType: string; from: number; to: number; cursor: string | null | undefined; catalogs: string }[] = [];
  const fetchPage = async (catalogs: string, o: { showType: "movie" | "series"; from: number; to: number; cursor?: string | null }) => {
    calls.push({ catalogs, showType: o.showType, from: o.from, to: o.to, cursor: o.cursor });
    return { ...(o.showType === "movie" ? (over.movie ?? page(movieFixture)) : (over.series ?? page(seriesFixture))), hasMore: false, nextCursor: null };
  };
  return { fetchPage, calls };
}

describe("dates: the New York day of the API's timestamp", () => {
  it("Netflix 07:59:59Z, Prime 08:00Z, Peacock 09:59Z and 05:00Z (EST) are all the same day", () => {
    const ts = (iso: string) => Date.parse(iso) / 1000;
    expect(leavingOn(ts("2026-12-07T07:59:59Z"))).toBe("2026-12-07");
    expect(leavingOn(ts("2026-12-07T08:00:00Z"))).toBe("2026-12-07");
    expect(leavingOn(ts("2026-12-07T09:59:00Z"))).toBe("2026-12-07");
    expect(leavingOn(ts("2026-12-07T05:00:00Z"))).toBe("2026-12-07");
    expect(leavingOn(ts("2026-07-07T04:00:00Z"))).toBe("2026-07-07"); // EDT midnight
  });
  it("a UTC time that is still the evening before in New York is the day before", () => {
    expect(leavingOn(Date.parse("2026-12-08T03:30:00Z") / 1000)).toBe("2026-12-07");
  });
  it("parses the API's tmdb refs", () => {
    expect(parseTmdbRef("movie/1122099")).toEqual({ mediaType: "movie", tmdbId: 1122099 });
    expect(parseTmdbRef("tv/4594")).toEqual({ mediaType: "tv", tmdbId: 4594 });
    for (const bad of ["", "person/3", "movie/abc", "movie/1/2", undefined, null]) expect(parseTmdbRef(bad)).toBeNull();
  });
});

describe("toDepartures: a changes page → rows", () => {
  it("real movie page: subscription rows by their New York day; Prime add-on channels are skipped", () => {
    const rows = toDepartures(page(movieFixture), NOW);
    const key = (r: DepartureRow) => `${r.mediaType}/${r.tmdbId} ${r.serviceKey} ${r.leavingOn}`;
    expect(rows.map(key).sort()).toEqual(
      [
        "movie/1002338 hulu 2026-12-07",
        "movie/1096197 hulu 2026-12-07",
        "movie/1214782 netflix 2026-12-07",
        "movie/857800 netflix 2026-12-07",
        "movie/1387739 prime-video 2026-12-07", // Prime's own subscription
        "movie/1455079 peacock 2026-12-07", // its Prime add-on row is skipped, the Peacock one stays
        "movie/1138194 hulu 2026-12-08",
        "movie/454292 netflix 2026-12-08",
      ].sort(),
    );
    expect(rows.every((r) => r.optionType === "flatrate")).toBe(true);
  });

  it("real series page: a title with both a subscription and a free row on one service is one row (the earlier date wins)", () => {
    const rows = toDepartures(page(seriesFixture), NOW);
    const peacock = rows.filter((r) => r.tmdbId === 44987);
    expect(peacock).toHaveLength(1);
    expect(peacock[0]).toMatchObject({ mediaType: "tv", serviceKey: "peacock", leavingOn: "2026-12-08" });
    expect(rows.every((r) => r.mediaType === "tv")).toBe(true);
    expect(rows.some((r) => r.tmdbId === 87083)).toBe(false); // an add-on only
  });

  const change = (o: Partial<SaChange> = {}): SaChange => ({ changeType: "expiring", itemType: "show", showId: "1", showType: "movie", service: { id: "netflix" }, streamingOptionType: "subscription", timestamp: Date.parse("2026-12-07T08:00:00Z") / 1000, ...o });
  const pg = (changes: SaChange[]): SaChangesPage => ({ changes, shows: { "1": { tmdbId: "movie/10" } }, hasMore: false });

  it("ignores a 'never' sentinel (year 2100), past days, rent / buy, season rows, unknown shows and services we can't name", () => {
    const rows = toDepartures(
      pg([
        change(), // the one that stays
        change({ service: { id: "tubi" }, streamingOptionType: "free", timestamp: Date.parse("2100-01-01T00:00:00Z") / 1000 }),
        change({ service: { id: "hulu" }, timestamp: Date.parse("2026-11-20T08:00:00Z") / 1000 }),
        change({ service: { id: "apple" }, streamingOptionType: "rent" }),
        change({ service: { id: "disney" }, season: 2 }),
        change({ service: { id: "peacock" }, showId: "2" }), // not in `shows`
        change({ service: { id: "hbo" }, itemType: "season" }),
        change({ service: { id: "paramount" }, streamingOptionType: "addon", addon: { id: "x", name: "Paramount+" } }),
        change({ service: { id: "" } }),
        change({ service: { id: "criterion" }, timestamp: undefined }),
      ]),
      NOW,
    );
    expect(rows.map((r) => r.serviceKey)).toEqual(["netflix"]);
  });

  it("keeps a date up to a year ahead, drops anything further", () => {
    const at = (days: number) => (NOW.getTime() + days * DAY) / 1000;
    const rows = toDepartures(pg([change({ timestamp: at(300) }), change({ service: { id: "hulu" }, timestamp: at(400) })]), NOW);
    expect(rows.map((r) => r.serviceKey)).toEqual(["netflix"]);
  });
});

describe("which services to ask the API about", () => {
  it("the saved services of the people waiting, mapped to catalogs (.subscription keeps Prime add-ons out)", () => {
    expect(catalogsFor([{ services: ["netflix", "prime-video", "hulu"] }, { services: ["hulu", "tubi", "mubi", "some-unknown-service"] }])).toEqual(["hulu.subscription", "mubi", "netflix", "prime.subscription", "tubi.free"]);
  });
  it("someone with no saved services means all services: the main paid ones", () => {
    const main = ["apple.subscription", "disney.subscription", "hbo.subscription", "hulu.subscription", "netflix", "paramount.subscription", "peacock.subscription", "prime.subscription"];
    expect(catalogsFor([{ services: null }])).toEqual(main);
    expect(catalogsFor([{ services: [] }, { services: ["tubi"] }])).toEqual([...main, "tubi.free"].sort());
    expect(catalogsFor([])).toEqual([]);
  });
});

describe("the sweep", () => {
  beforeEach(async () => {
    for (const u of ["a", "b", "c"]) await mkUser(db, u);
  });

  it("stores only titles on somebody's Want to watch / Watching shelf (movies and shows), and asks the API for the window now+1d to now+12d", async () => {
    await shelve("a", "movie", 1214782); // Netflix Dec 7
    await shelve("a", "movie", 1002338, "watching"); // Hulu
    await shelve("b", "movie", 857800, "watched"); // not waiting for it
    await shelve("b", "tv", 63333); // a show (Netflix Dec 9)
    await shelve("c", "movie", 63333); // a MOVIE with the show's id: not the show
    const api = fakeApi();
    const out = await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage });
    expect(api.calls.map((c) => c.showType)).toEqual(["movie", "series"]);
    const nowSec = NOW.getTime() / 1000;
    expect(api.calls[0]).toMatchObject({ from: nowSec + 86_400, to: nowSec + 12 * 86_400, cursor: null });
    expect(out).toMatchObject({ calls: 2, complete: true, rateLimited: false });
    expect((await rowsOf()).map((r) => `${r.mediaType}/${r.tmdbId} ${r.serviceKey} ${r.leavingOn}`)).toEqual(["movie/1002338 hulu 2026-12-07", "movie/1214782 netflix 2026-12-07", "tv/63333 netflix 2026-12-09"]);
    // no saved services anywhere: the main catalogs
    expect(api.calls[0].catalogs).toBe("apple.subscription,disney.subscription,hbo.subscription,hulu.subscription,netflix,paramount.subscription,peacock.subscription,prime.subscription");
    const st = await state();
    expect(st).toMatchObject({ month: "2026-12", calls: 2, lastAttempt: NOW.toISOString() });
    // both paid passes read to the end of the window (the fake API has no more pages)
    const end = new Date(NOW.getTime() + 12 * DAY + 1000).toISOString();
    expect(st!.passes).toEqual({ "movie:paid": { at: NOW.toISOString(), to: end }, "tv:paid": { at: NOW.toISOString(), to: end } });
  });

  it("free services get their own pass (after the paid ones), so their churn can't crowd the others out", async () => {
    await mkUser(db, "d", ["netflix", "tubi"]);
    await shelve("d", "movie", 1214782);
    const api = fakeApi();
    const out = await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage });
    expect(api.calls.map((c) => `${c.showType}:${c.catalogs}`)).toEqual(["movie:netflix", "series:netflix", "movie:tubi.free", "series:tubi.free"]);
    expect(Object.keys((await state())!.passes as object).sort()).toEqual(["movie:free", "movie:paid", "tv:free", "tv:paid"].sort());
    expect(out.complete).toBe(true);
  });

  it("asks only for the catalogs of the services people saved", async () => {
    await mkUser(db, "d", ["netflix", "hulu"]);
    await db.delete(userTitles);
    await shelve("d", "movie", 1214782);
    const api = fakeApi();
    await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage });
    expect(api.calls[0].catalogs).toBe("hulu.subscription,netflix");
  });

  it("a rerun refreshes last_seen_at and a changed date; first_seen_at stays", async () => {
    await shelve("a", "movie", 1214782);
    await runDeparturesSweep(db, { now: NOW, fetchPage: fakeApi().fetchPage });
    const [first] = await rowsOf();
    const later = new Date(NOW.getTime() + 3 * DAY);
    const moved = { ...page(movieFixture), changes: page(movieFixture).changes.map((c) => (c.showId === "5461092" ? { ...c, timestamp: Date.parse("2026-12-11T07:59:59Z") / 1000 } : c)) };
    await runDeparturesSweep(db, { now: later, fetchPage: fakeApi({ movie: moved }).fetchPage });
    const rows = await rowsOf();
    expect(rows).toHaveLength(1); // upsert, not a second row
    expect(rows[0].leavingOn).toBe("2026-12-11");
    expect(rows[0].lastSeenAt.getTime()).toBe(later.getTime());
    expect(rows[0].firstSeenAt.getTime()).toBe(first.firstSeenAt.getTime());
  });

  it("runs every 3 days (a little early is fine); --force ignores the schedule", async () => {
    await shelve("a", "movie", 1214782);
    const api = fakeApi();
    await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage });
    expect((await runDeparturesSweep(db, { now: new Date(NOW.getTime() + 2 * DAY), fetchPage: api.fetchPage })).skipped).toBe("not due");
    expect((await runDeparturesSweep(db, { now: new Date(NOW.getTime() + 2.6 * DAY), fetchPage: api.fetchPage })).skipped).toBeUndefined(); // 62 h: within the 12 h slack
    const n = api.calls.length;
    expect((await runDeparturesSweep(db, { now: new Date(NOW.getTime() + 2.7 * DAY), fetchPage: api.fetchPage })).skipped).toBe("not due");
    await runDeparturesSweep(db, { now: new Date(NOW.getTime() + 2.7 * DAY), fetchPage: api.fetchPage, force: true });
    expect(api.calls.length).toBe(n + 2);
  });

  it("makes no call when nobody waits for a title, or the key is missing", async () => {
    const api = fakeApi();
    expect((await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage })).skipped).toMatch(/nobody/);
    expect(api.calls).toHaveLength(0);
    vi.stubEnv("STREAMING_AVAILABILITY_API_KEY", "");
    expect((await runDeparturesSweep(db, { now: NOW })).skipped).toMatch(/KEY/);
  });

  const endless = (changes: (call: number) => SaChange[] = () => []) => {
    const calls: string[] = [];
    const fetchPage = async (c: string, o: { showType: "movie" | "series"; cursor?: string | null }): Promise<SaChangesPage> => {
      calls.push(`${o.showType}:${c}`);
      return { changes: changes(calls.length), shows: {}, hasMore: true, nextCursor: `c${calls.length}` };
    };
    return { calls, fetchPage };
  };

  it("reads at most 8 pages; paid movies first, and every later pass keeps at least a page", async () => {
    await mkUser(db, "d", ["netflix", "tubi"]);
    await shelve("d", "movie", 1214782);
    const api = endless();
    const out = await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage });
    // 4 passes: the first may use 8 - 3 = 5, the next 8 - 5 - 2 = 1, then 1, 1
    expect(api.calls).toEqual([...Array(5).fill("movie:netflix"), "series:netflix", "movie:tubi.free", "series:tubi.free"]);
    expect(out.calls).toBe(8);
    expect(out.complete).toBe(false);
  });

  it("a pass stops reading once it is past day 10 (a title leaving in 7 days has been seen), leaving pages for the others", async () => {
    await shelve("a", "movie", 1214782);
    const at = (days: number) => (NOW.getTime() + days * DAY) / 1000;
    // movie pages: day 3, day 7, day 10.5 -> stop; series: day 11 on the first page -> stop
    const api = endless((n) => [{ timestamp: at([3, 7, 10.5, 11][n - 1] ?? 11) }]);
    const out = await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage });
    expect(api.calls.map((c) => c.split(":")[0])).toEqual(["movie", "movie", "movie", "series"]);
    expect(out.complete).toBe(true);
    expect((await state())!.passes).toMatchObject({ "movie:paid": { to: new Date(at(10.5) * 1000).toISOString() }, "tv:paid": { to: new Date(at(11) * 1000).toISOString() } });
  });

  it("a cut-off pass records how far it read; a later sweep that read nothing leaves the old coverage alone", async () => {
    await shelve("a", "movie", 1214782);
    const at = (days: number) => (NOW.getTime() + days * DAY) / 1000;
    const a = await runDeparturesSweep(db, { now: NOW, fetchPage: endless(() => [{ timestamp: at(2) }]).fetchPage });
    expect(a.complete).toBe(false); // 7 pages read only as far as day 2
    expect((await state())!.passes).toMatchObject({ "movie:paid": { at: NOW.toISOString(), to: new Date(at(2) * 1000).toISOString() } });
    const later = new Date(NOW.getTime() + 3 * DAY);
    await runDeparturesSweep(db, { now: later, fetchPage: async () => { throw new SaRateLimitError("429", 429); } });
    expect((await state())!.passes).toMatchObject({ "movie:paid": { at: NOW.toISOString() } }); // unchanged
    expect((await state())!.lastAttempt).toBe(later.toISOString());
  });

  it("stops on a 429 (keeps what it stored, counts the pages, doesn't advance lastSweep) and a failing page doesn't stop the series", async () => {
    await shelve("a", "movie", 1214782);
    let n = 0;
    const out = await runDeparturesSweep(db, {
      now: NOW,
      fetchPage: async (_c, o) => {
        if (++n === 2) throw new SaRateLimitError("429", 429);
        return { ...page(movieFixture), hasMore: o.showType === "movie", nextCursor: "c" };
      },
    });
    expect(out).toMatchObject({ rateLimited: true, complete: false, calls: 1 });
    expect(await rowsOf()).toHaveLength(1);
    expect(n).toBe(2); // nothing after the 429
    expect(await departureCallsThisMonth(db, NOW)).toBe(1);
    expect((await state())!.passes).toMatchObject({ "movie:paid": { at: NOW.toISOString() } }); // what it read stays

    await db.delete(syncState);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    const out2 = await runDeparturesSweep(db, {
      now: NOW,
      fetchPage: async (_c, o) => {
        seen.push(o.showType);
        if (o.showType === "movie") throw new Error("boom");
        return { ...page(seriesFixture), hasMore: false };
      },
    });
    err.mockRestore();
    expect(seen).toEqual(["movie", "series"]);
    expect(out2.complete).toBe(false);
    expect(Object.keys((await state())!.passes as object)).toEqual(["tv:paid"]); // the failed pass read nothing
  });

  it("spends at most 80 calls a month, and the counter starts over in a new month", async () => {
    await shelve("a", "movie", 1214782);
    await db.insert(syncState).values({ key: "departures", value: { month: "2026-12", calls: 77, lastAttempt: "2026-11-20T00:00:00Z" } });
    const api = endless();
    const out = await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage });
    expect(out.calls).toBe(3); // 80 - 77
    expect(await departureCallsThisMonth(db, NOW)).toBe(80);
    expect((await runDeparturesSweep(db, { now: new Date(NOW.getTime() + 4 * DAY), fetchPage: api.fetchPage })).skipped).toMatch(/no calls left/);
    // January: a fresh 80
    const jan = new Date("2027-01-02T10:00:00Z");
    expect(await departureCallsThisMonth(db, jan)).toBe(0);
    expect((await runDeparturesSweep(db, { now: jan, fetchPage: api.fetchPage })).calls).toBe(8);
    expect(await departureCallsThisMonth(db, jan)).toBe(8);
  });

  it("never plans beyond what the API's own quota says is left", async () => {
    await shelve("a", "movie", 1214782);
    await db.insert(syncState).values({ key: "sa_quota", value: { granted: 1000, used: 997, reset: "2027-01-01T00:00:00Z" } });
    const api = endless();
    expect((await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage })).calls).toBe(3);
    await db.update(syncState).set({ value: { granted: 1000, used: 1000, reset: "2027-01-01T00:00:00Z" } }).where(eq(syncState.key, "sa_quota"));
    expect((await runDeparturesSweep(db, { now: NOW, fetchPage: api.fetchPage, force: true })).skipped).toMatch(/no calls left/);
  });
});

describe("quota split with the links step", () => {
  it("departuresReserve: the unspent part of the monthly 80", () => {
    expect(departuresReserve(0)).toBe(80);
    expect(departuresReserve(30)).toBe(50);
    expect(departuresReserve(80)).toBe(0);
    expect(departuresReserve(95)).toBe(0);
    expect(SYNC_CONFIG.departures.monthlyCalls).toBe(80);
  });

  const mkMovie = (id: number) => ({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, homeReleaseDate: "2026-11-20", usTheatricalDate: "2026-11-01", isListed: true, isAvailable: true });
  async function linksCalls(quotaUsed: number, departureCalls: number): Promise<number> {
    await db.delete(syncState);
    await db.delete(movies);
    await db.insert(movies).values([mkMovie(1), mkMovie(2), mkMovie(3)]);
    await db.insert(syncState).values({ key: "sa_quota", value: { granted: 1000, used: quotaUsed, reset: "2026-12-01T00:00:00Z" } });
    await db.insert(syncState).values({ key: "departures", value: { month: "2026-11", calls: departureCalls } });
    vi.stubEnv("STREAMING_AVAILABILITY_API_KEY", "k");
    let used = quotaUsed;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ tmdbId: "movie/1", streamingOptions: { us: [] } }), { status: 200, headers: { "x-quota-granted": "1000", "x-quota-used": String(++used), "x-quota-reset": "2026-12-01T00:00:00Z" } }));
    vi.stubGlobal("fetch", fetchMock);
    await runLinksSync(db, { now: new Date("2026-11-24T05:00:00Z"), maxCalls: 10, ignoreDailyAllowance: true });
    return fetchMock.mock.calls.length;
  }

  it("links stops 130 calls before the end of the month while no departure call was used (50 reserve + 80), 50 once all 80 were", async () => {
    // 1000 - 130 = 870 may be used: at 868 two calls fit, at 871 none.
    expect(await linksCalls(868, 0)).toBe(2);
    expect(await linksCalls(871, 0)).toBe(0);
    // all 80 departure calls spent: only the usual 50 stay back
    expect(await linksCalls(900, 80)).toBe(3);
    expect(await linksCalls(951, 80)).toBe(0);
    // half spent: 50 + 40
    expect(await linksCalls(909, 40)).toBe(1);
    expect(await linksCalls(911, 40)).toBe(0);
  });
});

describe("the notifier", () => {
  const today = todayUS(NOW);
  const day = (n: number) => addDays(today, n);
  const dep = (tmdbId: number, serviceKey: string, leaving: string, over: Partial<typeof titleDepartures.$inferInsert> = {}) =>
    db.insert(titleDepartures).values({ mediaType: "movie", tmdbId, serviceKey, optionType: "flatrate", leavingOn: leaving, expiresAt: new Date(`${leaving}T08:00:00Z`), lastSeenAt: NOW, ...over });
  /** Every pass read at `iso` as far as `to` (default: 12 days ahead). */
  const sweptAt = (iso = NOW.toISOString(), to = new Date(new Date(iso).getTime() + 12 * DAY).toISOString()) => {
    const cov = { at: iso, to };
    const value = { month: "2026-12", calls: 8, lastAttempt: iso, passes: { "movie:paid": cov, "tv:paid": cov, "movie:free": cov, "tv:free": cov } };
    return db.insert(syncState).values({ key: "departures", value }).onConflictDoUpdate({ target: syncState.key, set: { value } });
  };
  const made = async () => (await db.select().from(notifications)).map((n) => `${n.userId}:${n.type}:${n.mediaType}/${n.tmdbId}:${n.dedupeKey}`).sort();

  beforeEach(async () => {
    await mkUser(db, "a");
    await mkUser(db, "b", ["hulu"]); // saved services: Hulu only
    await sweptAt();
  });

  it("notifies for a departure 0 to 7 days away, one per (title, service, date); payload = service key + date only", async () => {
    for (const [id, n] of [[1, -1], [2, 0], [3, 7], [4, 8], [5, 3]] as const) {
      await dep(id, "netflix", day(n));
      await shelve("a", "movie", id);
    }
    expect(await notifyDepartures(db, NOW)).toBe(3);
    expect(await made()).toEqual([`a:departure_soon:movie/2:netflix-${day(0)}`, `a:departure_soon:movie/3:netflix-${day(7)}`, `a:departure_soon:movie/5:netflix-${day(3)}`]);
    const [n] = await db.select().from(notifications).where(eq(notifications.tmdbId, 5));
    expect(n.payload).toEqual({ service: "netflix", date: day(3) });
  });

  it("only Want to watch and Watching, movies and shows, never a different media type with the same id", async () => {
    await dep(1, "netflix", day(3));
    await dep(2, "netflix", day(3), { mediaType: "tv" });
    await shelve("a", "movie", 1, "watched");
    await shelve("b", "movie", 1, "stopped" as never).catch(() => {}); // movies have no Stopped shelf: the insert may fail, either way nothing is sent
    await shelve("a", "movie", 2); // a MOVIE 2: the departure is for show 2
    expect(await notifyDepartures(db, NOW)).toBe(0);
    await shelve("a", "tv", 2, "watching");
    await shelve("b", "movie", 1, "watching");
    await db.update(schema.userSettings).set({ services: ["netflix", "hulu"] }).where(eq(schema.userSettings.userId, "b"));
    expect(await notifyDepartures(db, NOW)).toBe(2);
    expect(await made()).toEqual([`a:departure_soon:tv/2:netflix-${day(3)}`, `b:departure_soon:movie/1:netflix-${day(3)}`]);
  });

  it("only services the user saved; a user with no saved services gets every service", async () => {
    await dep(1, "netflix", day(2));
    await dep(1, "hulu", day(4));
    await shelve("a", "movie", 1); // a: no settings row = all services
    await shelve("b", "movie", 1); // b: Hulu only
    expect(await notifyDepartures(db, NOW)).toBe(3);
    expect(await made()).toEqual([`a:departure_soon:movie/1:hulu-${day(4)}`, `a:departure_soon:movie/1:netflix-${day(2)}`, `b:departure_soon:movie/1:hulu-${day(4)}`]);
    // an explicitly empty list also means all services
    await mkUser(db, "c", []);
    await shelve("c", "movie", 1);
    expect(await notifyDepartures(db, NOW)).toBe(2);
  });

  it("reruns never double-notify; a moved date is a new alert; a second service is a second alert", async () => {
    await dep(1, "netflix", day(5));
    await shelve("a", "movie", 1);
    expect(await notifyDepartures(db, NOW)).toBe(1);
    expect(await notifyDepartures(db, NOW)).toBe(0);
    expect(await notifyDepartures(db, new Date(NOW.getTime() + DAY))).toBe(0); // tomorrow's run: same key
    await db.update(titleDepartures).set({ leavingOn: day(6) }).where(eq(titleDepartures.tmdbId, 1));
    expect(await notifyDepartures(db, NOW)).toBe(1);
    await dep(1, "hulu", day(6));
    expect(await notifyDepartures(db, NOW)).toBe(1);
    expect(await made()).toEqual([`a:departure_soon:movie/1:hulu-${day(6)}`, `a:departure_soon:movie/1:netflix-${day(5)}`, `a:departure_soon:movie/1:netflix-${day(6)}`]);
  });

  it("late-announced departures notify at once (any day inside the 7)", async () => {
    await dep(1, "netflix", day(2));
    await shelve("a", "movie", 1);
    expect(await notifyDepartures(db, NOW)).toBe(1);
  });

  it("the Departure alerts toggle: off sends nothing, on (default) sends", async () => {
    await dep(1, "netflix", day(3));
    await shelve("a", "movie", 1);
    await setNotificationPref(db, "a", "departure_soon" as never, false);
    expect(await notifyDepartures(db, NOW)).toBe(0);
    await setNotificationPref(db, "a", "departure_soon" as never, true);
    expect(await notifyDepartures(db, NOW)).toBe(1);
  });

  it("freshness: only rows the latest sweep of their kind still reported; no sweep, or a long-stale one, means silence", async () => {
    const swept = new Date(NOW.getTime() - 3 * DAY);
    await sweptAt(swept.toISOString());
    await dep(1, "netflix", day(3), { lastSeenAt: new Date(swept.getTime() - DAY) }); // not reported by the latest sweep (renewed?)
    await dep(2, "netflix", day(3), { lastSeenAt: swept }); // reported by it
    await shelve("a", "movie", 1);
    await shelve("a", "movie", 2);
    expect(await notifyDepartures(db, NOW)).toBe(1);
    expect(await made()).toEqual([`a:departure_soon:movie/2:netflix-${day(3)}`]);
    await sweptAt(new Date(NOW.getTime() - 11 * DAY).toISOString());
    await db.update(titleDepartures).set({ lastSeenAt: NOW });
    expect(await notifyDepartures(db, new Date(NOW.getTime()))).toBe(0); // the data is too old to trust
    await db.delete(syncState);
    expect(await notifyDepartures(db, NOW)).toBe(0); // never swept
  });

  it("a sweep that stopped short says nothing about later days: rows beyond how far it read wait for the next sweep", async () => {
    const early = new Date(NOW.getTime() + 2 * DAY + 3600_000).toISOString(); // read to the middle of day 2
    await sweptAt(NOW.toISOString(), early);
    await dep(1, "netflix", day(1), { expiresAt: new Date(NOW.getTime() + DAY) }); // before it: trusted
    await dep(2, "netflix", day(5), { expiresAt: new Date(NOW.getTime() + 5 * DAY) }); // beyond: unverified
    await shelve("a", "movie", 1);
    await shelve("a", "movie", 2);
    expect(await notifyDepartures(db, NOW)).toBe(1);
    expect(await made()).toEqual([`a:departure_soon:movie/1:netflix-${day(1)}`]);
  });

  it("each kind has its own coverage: free services and shows are judged by their own pass", async () => {
    await sweptAt();
    await db.update(syncState).set({ value: { month: "2026-12", calls: 8, lastAttempt: NOW.toISOString(), passes: { "movie:paid": { at: NOW.toISOString(), to: addDays(today, 12) + "T00:00:00Z" } } } });
    await dep(1, "netflix", day(3)); // movie, paid: covered
    await dep(2, "tubi", day(3)); // movie, free: no pass yet
    await dep(3, "netflix", day(3), { mediaType: "tv" }); // show, paid: no pass yet
    for (const id of [1, 2]) await shelve("a", "movie", id);
    await shelve("a", "tv", 3, "watching");
    expect(await notifyDepartures(db, NOW)).toBe(1);
    expect(await made()).toEqual([`a:departure_soon:movie/1:netflix-${day(3)}`]);
  });

  it("whole titles only: a season row (v2) is not announced yet", async () => {
    await dep(1, "netflix", day(3), { mediaType: "tv", season: 2 });
    await shelve("a", "tv", 1, "watching");
    expect(await notifyDepartures(db, NOW)).toBe(0);
  });

  it("runDeparturesSync: sweep then notify, one call", async () => {
    await db.delete(syncState);
    await shelve("a", "movie", 1214782);
    const day7 = new Date("2026-12-05T15:00:00Z"); // 2 days before the fixture's Dec 7
    const r = await runDeparturesSync(db, { now: day7, fetchPage: fakeApi().fetchPage });
    expect(r.sweep).toMatchObject({ complete: true });
    expect(r.notified).toBe(1);
  });
});

describe("retention", () => {
  it("deletes departures whose day has passed (New York), keeps today's and later", async () => {
    const today = todayUS(NOW);
    const mk = (tmdbId: number, d: string): DepartureRow => ({ mediaType: "movie", tmdbId, serviceKey: "netflix", optionType: "flatrate", leavingOn: d, expiresAt: new Date(`${d}T08:00:00Z`) });
    await upsertDepartures(db, [mk(1, addDays(today, -2)), mk(2, addDays(today, -1)), mk(3, today), mk(4, addDays(today, 5))], NOW);
    expect(await pruneDepartures(db, NOW)).toBe(2);
    expect((await rowsOf()).map((r) => r.tmdbId)).toEqual([3, 4]);
    expect(await pruneDepartures(db, NOW)).toBe(0);
  });
});

describe("rendering: bell item and push", () => {
  beforeEach(async () => {
    await mkUser(db, "a");
    await db.insert(schema.services).values({ key: "netflix", name: "Netflix" }).onConflictDoNothing();
    await db.insert(movies).values({ tmdbId: 7, title: "Heat", sortTitle: "heat", posterPath: "/heat.jpg" });
    await mkShow(db, 8, { name: "Severance", posterPath: "/sev.jpg" });
  });
  const put = (mediaType: "movie" | "tv", tmdbId: number, service: string, date: string) =>
    db.insert(notifications).values({ userId: "a", type: "departure_soon", mediaType, tmdbId, dedupeKey: `${service}-${date}`, payload: { service, date } });

  it("title and poster are looked up by id (movie or show), the service's name from services; copy: 'Heat leaves Netflix Fri, Dec 12.'", async () => {
    await put("movie", 7, "netflix", "2026-12-11");
    await put("tv", 8, "prime-video", "2026-12-12"); // no services row: a name from the key
    const items = await listNotifications(db, "a");
    const heat = items.find((i) => i.tmdbId === 7)!;
    if (heat.type !== "departure_soon") throw new Error("type");
    expect(heat.payload).toEqual({ mediaType: "movie", service: "netflix", serviceName: "Netflix", date: "2026-12-11", title: "Heat", posterPath: "/heat.jpg" });
    expect(departureParts(heat.payload, "2026-12-05")).toEqual(["Heat", " leaves Netflix Fri, Dec 11."]);
    const sev = items.find((i) => i.tmdbId === 8)!;
    if (sev.type !== "departure_soon") throw new Error("type");
    expect(sev.payload).toMatchObject({ mediaType: "tv", serviceName: "Prime Video", title: "Severance", posterPath: "/sev.jpg" });
    // the stored row has ids, the service key and the date only
    const [row] = await db.select().from(notifications).where(and(eq(notifications.tmdbId, 8)));
    expect(row.payload).toEqual({ service: "prime-video", date: "2026-12-12" });
  });

  it("push: title, 'Leaves Netflix Fri, Dec 11.', link to the movie / show page; a gone title reads generically", async () => {
    await put("movie", 7, "netflix", "2026-12-11");
    await put("tv", 8, "netflix", "2026-12-11");
    await put("movie", 99, "netflix", "2026-12-11");
    const items = await listNotifications(db, "a");
    const p = (id: number) => pushPayload(items.find((i) => i.tmdbId === id)!, "2026-12-05");
    expect(p(7)).toMatchObject({ title: "Heat", body: "Leaves Netflix Fri, Dec 11.", url: "/movie/7" });
    expect(p(8)).toMatchObject({ title: "Severance", url: "/tv/8" });
    expect(p(99)).toMatchObject({ title: "A title on your list", url: "/movie/99" });
    expect(JSON.stringify(p(7)).length).toBeLessThan(1000);
  });

  it("copy helpers: weekday date, past tense once the day has passed, service names from keys", () => {
    expect(fmtLeaveDate("2026-12-12", "2026-12-05")).toBe("Sat, Dec 12");
    expect(fmtLeaveDate("2027-01-02", "2026-12-30")).toBe("Sat, Jan 2, 2027");
    expect(departureWhen({ serviceName: "Netflix", date: "2026-12-11" }, "2026-12-11")).toBe("leaves Netflix Fri, Dec 11");
    expect(departureWhen({ serviceName: "Netflix", date: "2026-12-11" }, "2026-12-12")).toBe("left Netflix Fri, Dec 11");
    expect(departurePushBody({ serviceName: "Hulu", date: "2026-12-11" }, "2026-12-05")).toBe("Leaves Hulu Fri, Dec 11.");
    expect(departureHref("tv", 5)).toBe("/tv/5");
    expect(departureHref("movie", null)).toBe("/");
    expect(serviceLabel("hbo-max")).toBe("Hbo Max");
    expect(serviceLabel("hbo-max", "HBO Max")).toBe("HBO Max");
  });
});
