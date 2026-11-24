import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import mdbItem from "../lib/__fixtures__/mdblist-item.json";
import tmdbMovie from "../lib/__fixtures__/tmdb-movie.json";
import { runSync, type SyncDb } from "./run";

/** End-to-end pipeline against in-memory-ish PGlite with fetch mocked (no network). */
describe("runSync (mocked APIs)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    process.env.TMDB_READ_TOKEN = "t";
    process.env.MDBLIST_API_KEY = "k";
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("discovers, details, rates, lists", async () => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    vi.stubGlobal("fetch", async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname === "api.mdblist.com") return json([mdbItem]);
      if (url.pathname === "/3/genre/movie/list") return json({ genres: [{ id: 18, name: "Drama" }] });
      if (url.pathname === "/3/watch/providers/movie")
        return json({ results: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg" }, { provider_id: 1796, provider_name: "Netflix Standard with Ads", logo_path: "/n2.jpg" }] });
      if (url.pathname === "/3/discover/movie") return json({ page: 1, total_pages: 1, total_results: 1, results: [{ id: 1001, title: "x" }] });
      if (url.pathname === "/3/movie/1001") return json({ ...tmdbMovie, genres: [{ id: 18, name: "Drama" }] });
      void init;
      return new Response("nope", { status: 404 });
    });
    const s = await runSync(db, { budgetMs: 20_000 });
    expect(s.finished).toBe(true);
    expect(s.listed).toBe(1);
    // The back catalog walked every year (the mocked discover knows only the one new movie, already tracked) and rests.
    expect(s.backfill).toMatchObject({ yearsDone: 25, yearsTotal: 25, year: null, fetched: 0 });
    expect(s.mdblistCallsThisRun).toBe(1);
    const [m] = await db.select().from(schema.movies).where(eq(schema.movies.tmdbId, 1001));
    expect(m).toMatchObject({ sortTitle: "example movie", isListed: true, usTheatricalDate: "2026-02-06", usDigitalDate: "2026-03-20" });
    expect(m.homeReleaseDate! <= "2026-03-20").toBe(true);
    const svc = await db.select().from(schema.services);
    expect(svc.filter((x) => x.key === "netflix")).toHaveLength(1);
    const [r] = await db.select().from(schema.ratings);
    expect(r).toMatchObject({ rtCritic: 88, imdbVotes: 12345 });
  });
});
