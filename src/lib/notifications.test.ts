/**
 * Notifications keep ids, not TMDB data: the bell and the push read the CURRENT title and poster from `movies` / `shows` by id.
 * Old rows (written with a copy of title / poster) still render, using the copy only when the title row is gone.
 */
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import type { SyncDb } from "../sync/run";
import { makeDb, mkShow, mkUser } from "../test/tv-helpers";
import { listNotifications } from "./notifications";
import { deliverPendingPush, type PushSender } from "./push-delivery";
import { pushPayload, type PushPayload } from "./push-payload";
import { tvNotificationText } from "./tv-tracking";
import { entryName } from "./friend-review";

const { notifications, movies, shows, pushSubscriptions, userSettings, friendships } = schema;

/** The resolved payload of an item that has one (the movie and TV types). */
const payloadOf = (i: { type: string } | undefined) => (i as unknown as { payload: object }).payload;

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("notifications-refs");
});
beforeEach(async () => {
  for (const t of [notifications, pushSubscriptions, friendships, userSettings, shows, movies, schema.user]) await db.delete(t);
  for (const u of ["a", "b"]) {
    await mkUser(db, u);
    await db.insert(userSettings).values({ userId: u, handle: `h_${u}`, name: u } as never).onConflictDoNothing();
  }
});

const mkMovie = (id: number, title: string, posterPath: string | null) => db.insert(movies).values({ tmdbId: id, title, sortTitle: title.toLowerCase(), posterPath });
const put = (type: schema.NotificationType, mediaType: "movie" | "tv", tmdbId: number, payload: unknown, over: Partial<typeof notifications.$inferInsert> = {}) =>
  db.insert(notifications).values({ userId: "a", type, mediaType, tmdbId, payload: payload as never, dedupeKey: mediaType === "tv" ? `k${tmdbId}` : null, ...over }).returning().then((r) => r[0]);

describe("the bell reads the current title and poster", () => {
  it("movie notifications: stored payload has only the services; title and poster come from `movies`", async () => {
    await mkMovie(10, "Dune", "/new.jpg");
    await mkMovie(11, "Heat", null);
    await put("now_streaming", "movie", 10, { services: ["Netflix"] });
    await put("now_in_theaters", "movie", 11, {});
    const items = await listNotifications(db, "a");
    const by = (t: string) => items.find((i) => i.type === t)!;
    expect(payloadOf(by("now_streaming"))).toEqual({ title: "Dune", posterPath: "/new.jpg", services: ["Netflix"] });
    expect(payloadOf(by("now_in_theaters"))).toEqual({ title: "Heat", posterPath: null });
  });

  it("a rename / new poster shows at once, old copy or not", async () => {
    await mkMovie(10, "Old Name", "/old.jpg");
    await put("now_streaming", "movie", 10, { services: [], title: "Old Name", posterPath: "/old.jpg" }); // an old row
    await db.update(movies).set({ title: "New Name", posterPath: "/new.jpg" }).where(eq(movies.tmdbId, 10));
    expect(payloadOf((await listNotifications(db, "a"))[0])).toMatchObject({ title: "New Name", posterPath: "/new.jpg" });
  });

  it("TV notifications: show name and poster from `shows`; the line reads from the current name", async () => {
    await mkShow(db, 20, { name: "Severance", posterPath: "/sev.jpg" });
    await put("tv_new_episodes", "tv", 20, { season: 2, kind: "episode", first: 5, last: 5, count: 1, total: 10, part: null, parts: null, date: "2026-03-01" });
    await put("tv_season_announced", "tv", 20, { season: 3, date: "2027-03-04", episodes: 10 }, { dedupeKey: "S3" });
    await put("tv_on_your_services", "tv", 20, { services: ["Netflix", "Hulu"] }, { dedupeKey: "services" });
    const items = await listNotifications(db, "a");
    expect(items).toHaveLength(3);
    for (const i of items) {
      expect(payloadOf(i)).toMatchObject({ showName: "Severance", posterPath: "/sev.jpg" });
      expect(tvNotificationText(i as never, "2026-03-01")).toMatch(/^Severance/);
    }
  });

  it("old rows with a copy still render when the title row is gone (the copy is only a fallback)", async () => {
    await put("now_streaming", "movie", 30, { title: "Gone Movie", posterPath: "/g.jpg", services: ["Max"] });
    await put("tv_new_episodes", "tv", 31, { showName: "Gone Show", posterPath: "/s.jpg", season: 1, kind: "episode", first: 1, last: 1, count: 1, total: 8, part: null, parts: null, date: "2026-03-01" });
    const items = await listNotifications(db, "a");
    expect(payloadOf(items.find((i) => i.type === "now_streaming"))).toMatchObject({ title: "Gone Movie", posterPath: "/g.jpg" });
    expect(payloadOf(items.find((i) => i.type === "tv_new_episodes"))).toMatchObject({ showName: "Gone Show", posterPath: "/s.jpg" });
  });

  it("the current row beats an old copy, even when the poster was cleared (no stale artwork)", async () => {
    await mkMovie(40, "Kept", null);
    await put("now_in_theaters", "movie", 40, { title: "Stale", posterPath: "/stale.jpg" });
    expect(payloadOf((await listNotifications(db, "a"))[0])).toEqual({ title: "Kept", posterPath: null });
  });

  it("no title row and no copy: a generic line, no crash", async () => {
    await put("now_streaming", "movie", 50, { services: ["Max"] });
    await put("tv_new_episodes", "tv", 51, { season: 1, kind: "episode", first: 1, last: 1, count: 1, total: 8, part: null, parts: null, date: "2026-03-01" });
    await put("now_in_theaters", "movie", 52, {});
    const items = await listNotifications(db, "a");
    expect(items).toHaveLength(3);
    expect(payloadOf(items.find((i) => i.type === "now_streaming"))).toEqual({ title: null, posterPath: null, services: ["Max"] });
    expect(tvNotificationText(items.find((i) => i.type === "tv_new_episodes") as never)).toBe("A show you follow: new episode, S1 E1");
    expect(pushPayload(items.find((i) => i.type === "now_streaming")!).title).toBe("A movie on your list");
  });

  it("friends' reviews: titles by id (movie / show), season and episode labels from the numbers; old entries fall back to their copy", async () => {
    await db.insert(friendships).values({ requesterId: "a", addresseeId: "b", status: "accepted" });
    await mkMovie(60, "Oppenheimer", "/o.jpg");
    await mkShow(db, 61, { name: "The Bear", posterPath: "/bear.jpg" });
    const e = (kind: string, tmdbId: number, season: number | null, episode: number | null, at: string, extra: object = {}) => ({ userId: "b", kind, tmdbId, season, episode, rating: null, at, ...extra });
    await put("friend_review", "movie", 0, { entries: [e("movie", 60, null, null, "2026-03-01T01:00:00Z"), e("episode", 61, 3, 7, "2026-03-01T02:00:00Z"), e("season", 61, 3, null, "2026-03-01T03:00:00Z"), e("tv", 62, null, null, "2026-03-01T04:00:00Z", { title: "Old Copy", posterPath: "/c.jpg" }), e("movie", 63, null, null, "2026-03-01T05:00:00Z")] }, { dedupeKey: "2026-03-01" });
    const [n] = await listNotifications(db, "a");
    if (n.type !== "friend_review") throw new Error("type");
    const names = n.entries.map((l) => entryName(l));
    expect(names).toEqual(["a movie", "Old Copy", "The Bear Season 3", "The Bear S3 E7", "Oppenheimer"]); // newest first
    expect(n.entries.find((l) => l.kind === "movie" && l.title === "Oppenheimer")!.posterPath).toBe("/o.jpg");
    expect(n.entries.find((l) => l.title === "Old Copy")!.posterPath).toBe("/c.jpg");
    // the old label ("S3 E7 · Episode name") is never needed: nothing from TMDB is stored
    expect(n.entries.find((l) => l.kind === "episode")!.label).toBe("S3 E7");
  });
});

describe("a push is composed at send time from the current title", () => {
  it("renames between insert and send show up in the push; an old copy is ignored while the title row exists", async () => {
    await mkMovie(10, "Dune", "/d.jpg");
    await mkShow(db, 20, { name: "Severance" });
    await db.insert(pushSubscriptions).values({ userId: "a", endpoint: "https://push.example/1", p256dh: "p", auth: "a", label: "d" });
    await put("now_streaming", "movie", 10, { services: ["Netflix"], title: "Dune (stale copy)", posterPath: null });
    await put("tv_season_announced", "tv", 20, { season: 3, date: "2027-03-04", episodes: null }, { dedupeKey: "S3" });
    await db.update(movies).set({ title: "Dune: Part Two" }).where(eq(movies.tmdbId, 10));
    const sent: PushPayload[] = [];
    const send: PushSender = async (_t, body) => (sent.push(JSON.parse(body)), { status: 201 });
    await deliverPendingPush(db, { send });
    expect(sent.map((p) => p.title).sort()).toEqual(["Dune: Part Two", "Severance"]);
    expect(sent.find((p) => p.title === "Dune: Part Two")!.body).toBe("Now streaming on Netflix.");
  });

  it("a notification whose title is gone still pushes, generically", async () => {
    await db.insert(pushSubscriptions).values({ userId: "a", endpoint: "https://push.example/1", p256dh: "p", auth: "a", label: "d" });
    await put("now_in_theaters", "movie", 99, {});
    const sent: PushPayload[] = [];
    const send: PushSender = async (_t, body) => (sent.push(JSON.parse(body)), { status: 201 });
    await deliverPendingPush(db, { send });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: "A movie on your list", body: "Now in theaters." });
  });
});
