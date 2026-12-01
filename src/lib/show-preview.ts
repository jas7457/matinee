import "server-only";
import { cacheLife } from "next/cache";
import { REFERENCE_COUNTRY } from "./countries";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { titleCountry } from "@/db/schema";
import { DEFAULT_THRESHOLDS } from "./movie-filters";
import { episodesLabel, seasonsSummary } from "./show-status";
import { getShowDetail } from "./shows-query";
import { toPublicPreview, type PreviewFull, type PreviewPublic } from "./preview";

/**
 * What the hover preview shows for a TV show, the same for everybody (so it may be cached and shared): title, backdrop, overview, the
 * meta line (rating, years, seasons, genres) and scores, all from our own database. Only shows we already hold: the cards that carry
 * the hover are ours. null = unknown or adult. Never reads cookies, headers or the session; no MDBList / Streaming Availability calls
 * and no TMDB fetch.
 */
export async function getShowPreviewPublic(id: number): Promise<PreviewPublic | null> {
  const full = await getShowPreviewFull(id);
  return full ? toPublicPreview(full) : null;
}

/** The cached full payload (scores included): read only by `getShowPreviewPublic` (cuts the scores) and `getPreviewMe` (adds them for viewers who may see them). */
export async function getShowPreviewFull(id: number): Promise<PreviewFull | null> {
  "use cache";
  cacheLife({ stale: 120, revalidate: 600, expire: 3600 });
  const show = await getShowDetail(db, id, DEFAULT_THRESHOLDS, REFERENCE_COUNTRY, { fetchIfMissing: false });
  if (!show || show.adult) return null;
  const hasScores = [show.tomatometer, show.popcornmeter, show.imdb].some((s) => s.value !== null);
  const seasons = seasonsSummary(show.seasons, show.episodes);
  // The age rating of every country that has one (the viewer's own is picked in the browser; see `previewMeta`).
  const certRows = await db.select({ country: titleCountry.country, cert: titleCountry.certification }).from(titleCountry).where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, id), isNotNull(titleCountry.certification)));
  const certs: Record<string, string> = Object.fromEntries(certRows.flatMap((r) => (r.cert ? [[r.country, r.cert]] : [])));
  if (!certs[REFERENCE_COUNTRY] && show.contentRating) certs[REFERENCE_COUNTRY] = show.contentRating;
  return {
    id,
    media: "tv",
    title: show.name,
    meta: [show.years, seasons ?? episodesLabel(show.episodes), show.genres.slice(0, 2).join(", ")].filter((b): b is string => !!b),
    certifications: certs,
    certAt: 0,
    overview: show.overview,
    backdropPath: show.backdropPath,
    posterPath: show.posterPath,
    posterColor: show.posterColor,
    scores: hasScores
      ? {
          tomatometer: { value: show.tomatometer.value, count: show.tomatometer.count },
          popcornmeter: { value: show.popcornmeter.value, count: show.popcornmeter.count },
          imdb: { value: show.imdb.value, count: show.imdb.count },
        }
      : null,
  };
}
