import "server-only";
import { cacheLife } from "next/cache";
import { db } from "@/db";
import { fmtDate } from "./format";
import { DEFAULT_THRESHOLDS } from "./movie-filters";
import { episodesLabel, seasonsSummary } from "./show-status";
import { getShowDetail } from "./shows-query";
import type { PreviewPublic } from "./preview";
import { getShowExtras } from "./tmdb-show-extras";
import { isYoutubeKey } from "./trailer";

/**
 * What the hover preview shows for a TV show, the same for everybody (so it may be cached and shared): our own data (years, seasons,
 * run line, network, creators, scores, where to watch) plus the live TMDB cast (cached a day, shared with the show page). Only shows we
 * already hold: the cards that carry the hover are ours. null = unknown or adult. Never reads cookies, headers or the session; no
 * MDBList / Streaming Availability calls and no on-demand TMDB fetch of a new show.
 */
export async function getShowPreviewPublic(id: number): Promise<PreviewPublic | null> {
  "use cache";
  cacheLife({ stale: 120, revalidate: 600, expire: 3600 });
  const [show, extras] = await Promise.all([getShowDetail(db, id, DEFAULT_THRESHOLDS, { fetchIfMissing: false }), getShowExtras(id).catch(() => null)]);
  if (!show || show.adult) return null;
  const hasScores = [show.tomatometer, show.popcornmeter, show.imdb].some((s) => s.value !== null) || show.metacritic.value !== null;
  const seasons = seasonsSummary(show.seasons, show.episodes);
  const upcoming = show.soon && !show.soon.out ? show.soon : null;
  return {
    id,
    media: "tv",
    known: true,
    title: show.name,
    year: show.firstAirDate ? Number(show.firstAirDate.slice(0, 4)) : null,
    runtime: show.episodeRunTime,
    certification: show.contentRating,
    meta: [show.contentRating, show.years, seasons ?? episodesLabel(show.episodes), show.genres.slice(0, 2).join(", ")].filter((b): b is string => !!b),
    genres: show.genres.slice(0, 3),
    tagline: show.tagline,
    overview: show.overview,
    backdropPath: show.backdropPath,
    posterPath: show.posterPath,
    posterColor: show.posterColor,
    trailerKey: [show.trailerKey, extras?.trailerKey].find((k) => isYoutubeKey(k)) ?? null,
    directors: [],
    creators: show.createdBy.slice(0, 2).map((p) => p.name),
    network: show.networks[0]?.name ?? null,
    runLine: show.runLine,
    cast: (extras?.cast ?? []).slice(0, 3).map((p) => p.name),
    scores: hasScores
      ? {
          tomatometer: { value: show.tomatometer.value, count: show.tomatometer.count },
          popcornmeter: { value: show.popcornmeter.value, count: show.popcornmeter.count },
          imdb: { value: show.imdb.value, count: show.imdb.count },
          metacritic: show.metacritic,
          letterboxd: { value: null, count: null },
        }
      : null,
    where: show.where,
    status: show.where.length ? "streaming" : upcoming ? "coming" : "none",
    arrival: !show.where.length && upcoming ? `Season ${upcoming.seasonNumber} premieres ${fmtDate(upcoming.date)}` : null,
  };
}
