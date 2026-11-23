/**
 * Compute artwork colors that are missing:
 *   movies.poster_palette + poster_color (dominant / accent / shadow from the w92 poster)
 *   services.brand_color (from each service's logo)
 * Usage: pnpm backfill:colors [--all]   (--all recomputes everything)
 * Downloads tiny images from TMDB (no API key needed); safe to re-run.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { movies } from "../src/db/schema";
import { fetchPosterPalette } from "../src/lib/poster-color";
import { fillServiceColors, type SyncDb } from "../src/sync/run";

async function main() {
  const all = process.argv.includes("--all");
  const db = createDb();

  const rows = await db
    .select({ id: movies.tmdbId, title: movies.title, posterPath: movies.posterPath })
    .from(movies)
    .where(and(isNotNull(movies.posterPath), all ? undefined : or(isNull(movies.posterPalette), isNull(movies.posterColor))));
  console.log(`${rows.length} movies to color${all ? " (all)" : ""}`);

  let done = 0;
  let failed = 0;
  const queue = [...rows];
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      const palette = await fetchPosterPalette(r.posterPath);
      if (!palette) {
        failed++;
        console.warn(`  no color for ${r.id} ${r.title}`);
        continue;
      }
      await db.update(movies).set({ posterPalette: palette, posterColor: palette.dominant }).where(eq(movies.tmdbId, r.id));
      if (++done % 100 === 0) console.log(`  ${done}/${rows.length}`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`Movies: ${done} colored, ${failed} failed.`);

  await fillServiceColors(db as unknown as SyncDb, { all });
  console.log("Service brand colors updated.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
