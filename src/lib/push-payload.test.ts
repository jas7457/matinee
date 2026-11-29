import { describe, expect, it } from "vitest";
import type * as schema from "../db/schema";
import type { NotificationItem } from "./notifications";
import type { TvResolved } from "./tv-tracking";
import { PUSH_BADGE, PUSH_ICON, pushPayload, testPayload } from "./push-payload";

const base = { id: "11111111-1111-1111-1111-111111111111", tmdbId: 42, createdAt: new Date("2026-03-01T12:00:00Z"), read: false };
const actor = { handle: "sarah", name: "Sarah", image: null };
const drop = (over: Partial<schema.TvDropPayload> = {}): TvResolved<schema.TvDropPayload> => ({ showName: "Severance", posterPath: null, season: 2, kind: "episode", first: 5, last: 5, count: 1, total: 10, part: null, parts: null, date: "2026-03-01", ...over });

const items: Record<string, NotificationItem> = {
  now_streaming: { ...base, type: "now_streaming", payload: { title: "Dune", posterPath: null, services: ["Netflix", "Hulu", "Max", "Peacock"] } },
  now_in_theaters: { ...base, type: "now_in_theaters", payload: { title: "Dune", posterPath: null } },
  tv_new_episodes: { ...base, type: "tv_new_episodes", payload: drop() },
  tv_season_premiere: { ...base, type: "tv_season_premiere", payload: drop({ kind: "premiere", season: 3, first: 1, last: 3, count: 3 }) },
  tv_season_announced: { ...base, type: "tv_season_announced", payload: { showName: "Severance", posterPath: null, season: 3, date: "2026-03-04", episodes: 10 } },
  tv_on_your_services: { ...base, type: "tv_on_your_services", payload: { showName: "Severance", posterPath: null, services: ["Netflix", "Hulu"] } },
  departure_soon: { ...base, type: "departure_soon", payload: { mediaType: "movie", service: "netflix", serviceName: "Netflix", date: "2026-03-08", title: "Dune", posterPath: null } },
  friend_review: { ...base, type: "friend_review", authors: [actor], entries: [{ kind: "movie", title: "Oppenheimer", label: null, posterPath: null, rating: 18, href: "/movie/872585", author: actor }] },
  friend_request: { ...base, type: "friend_request", actor },
  friend_accepted: { ...base, type: "friend_accepted", actor },
  list_joined: { ...base, type: "list_joined", actor, list: { slug: "movie-night", name: "Movie night" }, count: 1 },
  list_invited: { ...base, type: "list_invited", actor, list: { slug: "movie-night", name: "Movie night" }, count: 1 },
  list_items_added: { ...base, type: "list_items_added", actor, list: { slug: "movie-night", name: "Movie night" }, count: 3 },
  view_invited: { ...base, type: "view_invited", actor, view: { id: "5a6a3f0e-8d2b-4b64-9d6c-0f3a8f4b1c11", name: "Short horror" } },
};

describe("pushPayload", () => {
  it("builds a small, complete payload for every one of the 14 notification types", () => {
    expect(Object.keys(items)).toHaveLength(14);
    for (const [type, item] of Object.entries(items)) {
      const p = pushPayload(item, "2026-03-01");
      expect(p.title.length, type).toBeGreaterThan(0);
      expect(p.title.length, type).toBeLessThanOrEqual(80);
      expect(p.body.length, type).toBeGreaterThan(0);
      expect(p.body.length, type).toBeLessThanOrEqual(160);
      expect(p.url, type).toMatch(/^\/[^/]/);
      expect(p.tag).toBe(`matinee-${base.id}`);
      expect(p.id, type).toBe(base.id); // the service worker marks this notification read when the push is tapped
      expect(p.icon).toBe(PUSH_ICON);
      expect(p.badge).toBe(PUSH_BADGE);
      expect(JSON.stringify(p).length, type).toBeLessThan(1000);
    }
  });

  it("copy and links per type", () => {
    const at = (k: string) => pushPayload(items[k], "2026-03-01");
    expect(at("now_streaming")).toMatchObject({ title: "Dune", body: "Now streaming on Netflix, Hulu, Max +1.", url: "/movie/42" });
    expect(at("now_in_theaters")).toMatchObject({ title: "Dune", body: "Now in theaters.", url: "/movie/42" });
    expect(at("tv_new_episodes")).toMatchObject({ title: "Severance", body: "New episode, S2 E5.", url: "/tv/42?season=2#seasons" });
    expect(at("tv_season_premiere")).toMatchObject({ title: "Severance", body: "Season 3 is out, first 3 episodes.", url: "/tv/42?season=3#seasons" });
    expect(at("tv_season_announced")).toMatchObject({ title: "Severance", body: "Season 3 announced, coming Mar 4.", url: "/tv/42?season=3#seasons" });
    expect(at("tv_on_your_services")).toMatchObject({ title: "Severance", body: "Now on Netflix, Hulu.", url: "/tv/42" });
    expect(at("friend_review")).toMatchObject({ title: "Friends’ reviews", body: "Sarah reviewed Oppenheimer ★★★★½", url: "/movie/872585" });
    expect(at("friend_request")).toMatchObject({ title: "Friend request", body: "Sarah sent you a friend request.", url: "/friends?tab=requests" });
    expect(at("friend_accepted")).toMatchObject({ body: "Sarah accepted your friend request.", url: "/u/sarah" });
    expect(at("list_invited")).toMatchObject({ title: "Movie night", body: "Sarah shared a list with you.", url: "/l/movie-night" });
    expect(at("view_invited")).toMatchObject({ title: "Short horror", body: "Sarah shared a smart list with you.", url: "/v/5a6a3f0e-8d2b-4b64-9d6c-0f3a8f4b1c11" });
    expect(at("list_joined")).toMatchObject({ title: "Movie night", body: "Sarah joined your list.", url: "/l/movie-night" });
    expect(at("list_items_added")).toMatchObject({ title: "Movie night", body: "Sarah added 3 movies.", url: "/l/movie-night" });
  });

  it("a friends' review bundle links to /friends and names everyone; nothing but the notification's own text is in the payload", () => {
    const bundle: NotificationItem = { ...items.friend_review, authors: [actor, { handle: "tom", name: "Tom", image: null }], entries: [items.friend_review.type === "friend_review" ? items.friend_review.entries[0] : (null as never), { kind: "episode", title: "The Bear", label: "S3 E7 · Name", posterPath: null, rating: null, href: "/tv/1?season=3#seasons", author: { handle: "tom", name: "Tom", image: null } }] } as NotificationItem;
    const p = pushPayload(bundle);
    expect(p.url).toBe("/friends");
    expect(p.body).toBe("Sarah and Tom posted reviews: Oppenheimer and The Bear S3 E7");
    // no handle, id or image path of anyone leaks into the body or title
    expect(JSON.stringify(p)).not.toMatch(/sarah"|@|image/i);
  });

  it("a single list item reads 'a movie'; a read-on-open test payload goes to settings", () => {
    expect(pushPayload({ ...items.list_items_added, count: 1 } as NotificationItem).body).toBe("Sarah added a movie.");
    expect(testPayload()).toMatchObject({ tag: "matinee-test", url: "/settings/notifications" });
    expect(testPayload().id).toBeUndefined();
  });

  it("a title we no longer hold reads generically, never crashes", () => {
    expect(pushPayload({ ...items.now_streaming, payload: { title: null, posterPath: null, services: ["Netflix"] } } as NotificationItem)).toMatchObject({ title: "A movie on your list", body: "Now streaming on Netflix." });
    expect(pushPayload({ ...items.now_in_theaters, payload: { title: null, posterPath: null } } as NotificationItem)).toMatchObject({ title: "A movie on your list", body: "Now in theaters." });
    const bundle = { ...items.friend_review, entries: [{ kind: "episode", title: null, label: "S3 E7", posterPath: null, rating: null, href: "/tv/1?season=3#seasons", author: actor }] } as NotificationItem;
    expect(pushPayload(bundle).body).toBe("Sarah reviewed an episode of a show");
  });

  it("long names are clipped", () => {
    const p = pushPayload({ ...items.now_in_theaters, payload: { title: "x".repeat(200), posterPath: null } } as NotificationItem);
    expect(p.title.length).toBe(80);
    expect(p.title.endsWith("…")).toBe(true);
  });
});
