import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { countMyReviews, getMyReviews } from "./tv-reviews";

const { movies, shows, user, userSettings, userTitles } = schema;

describe("Library: my reviews (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-lib-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });
  beforeEach(async () => {
    await db.delete(userTitles);
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of ["a", "b"]) {
      await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    await db.insert(movies).values({ tmdbId: 5, title: "Movie 5", sortTitle: "movie 5", isAvailable: true }).onConflictDoNothing();
    await db.insert(shows).values({ tmdbId: 5, name: "Show 5", sortName: "show 5", isListed: true, isAvailable: true, status: "Returning Series", firstAirDate: "2020-01-01" }).onConflictDoNothing();
  });
  const at = (d: number) => new Date(2026, 0, d);

  it("reviews of every visibility are mine to read; others' never appear; counts match", async () => {
    await db.insert(userTitles).values([
      { userId: "a", mediaType: "movie", tmdbId: 5, status: "watched", rating: 16, ratedAt: at(1), review: "Mine, private <script>", reviewVisibility: "private", reviewUpdatedAt: at(5) },
      { userId: "a", mediaType: "tv", tmdbId: 5, status: "watched", review: "Mine, public", reviewVisibility: "public", reviewUpdatedAt: at(6) },
      { userId: "b", mediaType: "movie", tmdbId: 5, status: "watched", review: "Theirs", reviewVisibility: "public", reviewUpdatedAt: at(7) },
    ]);
    const rows = (await getMyReviews(db, "a")).items;
    expect(rows.map((r) => [r.kind, r.title, r.review, r.visibility])).toEqual([
      ["tv", "Show 5", "Mine, public", "public"],
      ["movie", "Movie 5", "Mine, private <script>", "private"],
    ]);
    expect((await countMyReviews(db, "a")).all).toBe(2);
    expect((await countMyReviews(db, "nobody")).all).toBe(0);
  });
});
