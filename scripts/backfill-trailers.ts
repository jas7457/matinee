/**
 * Fill `movies.trailer_key` (YouTube id of the best trailer) from TMDB's /movie/{id}/videos.
 * Usage: pnpm backfill:trailers [--all]   (without --all, movies that already have a key are skipped)
 * Goes through the throttled TMDB client (~20 requests/s); newest listed movies first. Safe to re-run.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { and, desc, eq, isNull } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { movies } from "../src/db/schema";
import { getMovieVideos } from "../src/lib/tmdb";
import { pickTrailerKey } from "../src/lib/trailer";

async function main() {
  const all = process.argv.includes("--all");
  const db = createDb();
  const rows = await db
    .select({ id: movies.tmdbId, title: movies.title })
    .from(movies)
    .where(all ? undefined : and(isNull(movies.trailerKey)))
    .orderBy(desc(movies.isListed), desc(movies.homeReleaseDate));
  console.log(`${rows.length} movies to check${all ? " (all)" : ""}`);

  let found = 0;
  let none = 0;
  let failed = 0;
  let n = 0;
  const queue = [...rows];
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      try {
        const key = pickTrailerKey((await getMovieVideos(r.id)).results);
        if (key) {
          await db.update(movies).set({ trailerKey: key }).where(eq(movies.tmdbId, r.id));
          found++;
        } else none++;
      } catch (err) {
        failed++;
        console.warn(`  ${r.id} ${r.title}: ${(err as Error).message}`);
      }
      if (++n % 250 === 0) console.log(`  ${n}/${rows.length} (${found} with trailer)`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`Done: ${found} trailer keys stored, ${none} without a trailer, ${failed} failed.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
