/**
 * Compute `movies.poster_color` (dominant poster color) for movies that don't have one yet.
 * Usage: pnpm backfill:colors [--all]   (--all recomputes every movie with a poster)
 * Downloads each movie's tiny w92 poster from TMDB (no API key needed); safe to re-run.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { movies } from "../src/db/schema";
import { fetchPosterColor } from "../src/lib/poster-color";

async function main() {
  const all = process.argv.includes("--all");
  const db = createDb();
  const rows = await db
    .select({ id: movies.tmdbId, title: movies.title, posterPath: movies.posterPath })
    .from(movies)
    .where(and(isNotNull(movies.posterPath), all ? undefined : isNull(movies.posterColor)));
  console.log(`${rows.length} movies to color${all ? " (all)" : ""}`);

  let done = 0;
  let failed = 0;
  const queue = [...rows];
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      const color = await fetchPosterColor(r.posterPath);
      if (!color) {
        failed++;
        console.warn(`  no color for ${r.id} ${r.title}`);
        continue;
      }
      await db.update(movies).set({ posterColor: color }).where(eq(movies.tmdbId, r.id));
      if (++done % 50 === 0) console.log(`  ${done}/${rows.length}`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`Done: ${done} colored, ${failed} failed.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
