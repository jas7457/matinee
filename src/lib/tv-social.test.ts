import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { loadActivity, type ActivityOwner } from "./activity";
import { getActivity, getProfile, getProfileCounts } from "./social-queries";
import { toRelation } from "./friends";
import { getVisibleReviewsForUser } from "./tv-reviews";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));

const { movies, shows, userTitles, user, userSettings, friendships, notifications, writeLimits } = schema;
const T = { minCritics: 0, minAudience: 0, minVotes: 0 };

describe("TV on profiles and in the activity feed (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-tvsocial-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });

  // a = viewer, b = their friend, c = stranger
  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(friendships);
    await db.delete(userTitles);
    await db.delete(writeLimits);
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of ["a", "b", "c"]) {
      await db.insert(user).values({ id, name: `User ${id.toUpperCase()}`, email: `${id}@secret.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` }).onConflictDoNothing();
    }
    await db.insert(friendships).values({ requesterId: "a", addresseeId: "b", status: "accepted" });
    // Movie 5 and show 5 share an id.
    await db.insert(movies).values({ tmdbId: 5, title: "Movie Five", sortTitle: "movie five" }).onConflictDoNothing();
    await db.insert(shows).values([{ tmdbId: 5, name: "Show Five", sortName: "show five", isListed: true }, { tmdbId: 6, name: "Show Six", sortName: "show six", isListed: true }]).onConflictDoNothing();
  });

  const put = (userId: string, mediaType: "movie" | "tv", tmdbId: number, over: Record<string, unknown> = {}) =>
    db.insert(userTitles).values({ userId, mediaType, tmdbId, status: "watched", ...over });
  const profileOf = async (viewer: string, owner: string) => (await getProfile(db, viewer, `${owner}_user`))!;
  const now = () => new Date();

  const ownerOf = (p: Awaited<ReturnType<typeof profileOf>>): ActivityOwner => ({ id: p.id, relation: toRelation(p.relation), shelvesVisible: p.shelvesVisible });
  const reviewsOf = async (viewer: string, author: string, kind: "tv" | "movie") => (await getVisibleReviewsForUser(db, viewer, author, { kind })).items;

  it("counts add movies and shows; the browser tells them apart (same id, no mix-up) and carries ratings", async () => {
    await put("b", "movie", 5, { rating: 20, ratedAt: now() });
    await put("b", "tv", 5, { status: "stopped", rating: 12, ratedAt: now() });
    await put("b", "tv", 6, { status: "watching" });
    const p = await profileOf("a", "b");
    expect((await getProfileCounts(db, "a", p)).shelves).toMatchObject({ watched: 1, watching: 1, stopped: 1 });
    expect((await getProfileCounts(db, "a", p)).ratings).toBe(2);
    const all = await loadActivity(db, ownerOf(p), T);
    expect(all.filter((e) => e.status === "stopped").map((e) => e.show?.name)).toEqual(["Show Five"]);
    expect(all.filter((e) => e.status === "watched").map((e) => e.movie.title)).toEqual(["Movie Five"]);
    expect(all.filter((e) => e.rating !== null).map((e) => [e.mediaType, e.movie.title, e.rating]).sort()).toEqual([["movie", "Movie Five", 20], ["tv", "Show Five", 12]]);
    expect(new Set(all.map((e) => e.key)).size).toBe(3); // movie 5 and show 5 have different keys
  });

  it("reviews per media type; visibility rules are the same (private never shown, shelves hidden hides the rating)", async () => {
    await put("b", "tv", 5, { review: "friends-tv", reviewVisibility: "friends", reviewUpdatedAt: now(), rating: 16 });
    await put("b", "tv", 6, { review: "private-tv", reviewVisibility: "private", reviewUpdatedAt: now() });
    await put("b", "movie", 5, { review: "movie-review", reviewVisibility: "public", reviewUpdatedAt: now() });
    const p = await profileOf("a", "b");
    expect((await reviewsOf("a", "b", "tv")).map((r) => [r.kind, r.title, r.review, r.rating])).toEqual([["tv", "Show Five", "friends-tv", 16]]);
    expect((await reviewsOf("a", "b", "movie")).map((r) => [r.kind, r.title])).toEqual([["movie", "Movie Five"]]);
    expect((await getProfileCounts(db, "a", p)).reviews).toBe(2);
    // The browser's "has review" only ever says yes for a review the viewer may read: the private one is invisible, not even a flag.
    const viewed = await loadActivity(db, ownerOf(p), T);
    expect(viewed.filter((e) => e.hasReview).map((e) => e.movie.title).sort()).toEqual(["Movie Five", "Show Five"]);
    expect(viewed.find((e) => e.tmdbId === 6)!.hasReview).toBe(false);
    // A stranger (not a friend) sees only public reviews: none for TV.
    expect(await reviewsOf("c", "b", "tv")).toEqual([]);
    expect((await reviewsOf("c", "b", "movie")).map((r) => r.review)).toEqual(["movie-review"]);
    // The owner sees their private one too.
    expect((await reviewsOf("b", "b", "tv")).map((r) => r.review).sort()).toEqual(["friends-tv", "private-tv"]);
    // Shelves private: the review stays (own visibility), its rating goes.
    await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "b"));
    expect((await reviewsOf("a", "b", "tv"))[0].rating).toBeNull();
  });

  it("activity: a friend's TV activity shows up beside movies, once per (friend, media type, id), with the show's name and the right link target", async () => {
    await put("b", "movie", 5, { statusChangedAt: new Date(Date.now() - 3_600_000) });
    await put("b", "tv", 5, { status: "stopped", statusChangedAt: new Date(Date.now() - 1_000) });
    await put("b", "tv", 6, { status: "watching", statusChangedAt: new Date(Date.now() - 2_000) });
    const feed = await getActivity(db, "a");
    expect(feed.items.map((i) => [i.mediaType, i.tmdbId, i.title, i.status, i.kind])).toEqual([
      ["tv", 5, "Show Five", "stopped", "shelf"],
      ["tv", 6, "Show Six", "watching", "shelf"],
      ["movie", 5, "Movie Five", "watched", "shelf"],
    ]);
  });

  it("activity: TV ratings and reviews follow the same visibility; a stranger sees nothing", async () => {
    await put("b", "tv", 5, { status: "watched", rating: 20, ratedAt: now(), review: "so good", reviewVisibility: "friends", reviewUpdatedAt: now() });
    expect((await getActivity(db, "a")).items[0]).toMatchObject({ mediaType: "tv", kind: "review", review: "so good", rating: 20 });
    expect((await getActivity(db, "c")).items).toEqual([]);
    // Shelves private: no shelf or rating, the review remains.
    await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "b"));
    expect((await getActivity(db, "a")).items[0]).toMatchObject({ kind: "review", status: null, rating: null });
    // A private review hides the whole event once shelves are private too.
    await db.update(userTitles).set({ reviewVisibility: "private" }).where(eq(userTitles.userId, "b"));
    expect((await getActivity(db, "a")).items).toEqual([]);
  });

  it("the activity list renders a show with a TV chip and a /tv link; text is escaped", async () => {
    const { ActivityList } = await import("../components/social/activity-list");
    const html = renderToStaticMarkup(
      createElement(ActivityList, {
        items: [
          { who: { handle: "b_user", name: "<b>Bob</b>", image: null }, kind: "shelf", scope: "title", label: null, href: "/tv/5", tmdbId: 5, mediaType: "tv", title: "<i>Show</i>", posterPath: null, status: "stopped", rating: null, review: null, at: new Date() },
          { who: { handle: "b_user", name: "Bob", image: null }, kind: "shelf", scope: "title", label: null, href: "/movie/5", tmdbId: 5, mediaType: "movie", title: "Movie", posterPath: null, status: "watched", rating: null, review: null, at: new Date() },
        ],
      }),
    );
    expect(html).toContain('href="/tv/5"');
    expect(html).toContain('href="/movie/5"');
    expect(html).toContain("stopped watching");
    expect(html).toContain(">TV<");
    expect(html).not.toContain("<i>Show</i>");
    expect(html).toContain("&lt;i&gt;Show&lt;/i&gt;");
  });
});
