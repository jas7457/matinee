/**
 * Static fixtures for the TV mockup (fetched once from TMDB by `fetch-fixtures.mts`; scores are invented but plausible).
 * Nothing here touches an API or the database.
 */
import { fmtDate, fmtShort } from "@/lib/format";
import type { PosterPalette } from "@/lib/poster-color";
import type { WhereGroup } from "@/lib/movies-query";
import browseJson from "./browse.json";
import moviesJson from "./movies.json";
import showsJson from "./shows.json";

/** The mock's "today", fixed so the pages are deterministic and prerendered. */
export const TODAY = "2026-11-26";

type Provider = { id: number; name: string; logoPath: string | null };
type EpisodeRef = { airDate: string; season: number; episode: number };

export type Show = {
  id: number;
  name: string;
  tagline: string | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  palette: PosterPalette | null;
  firstAirDate: string;
  lastAirDate: string | null;
  status: string;
  inProduction: boolean;
  seasons: { number: number; airDate: string | null; episodes: number }[];
  episodeCount: number;
  episodeRuntime: number | null;
  networks: { id: number; name: string; logoPath: string | null }[];
  creators: { id: number; name: string }[];
  genres: string[];
  originalLanguage: string;
  originalName: string;
  certification: string | null;
  nextEpisode: EpisodeRef | null;
  lastEpisode: (EpisodeRef & { type: string }) | null;
  imdbId: string | null;
  homepage: string | null;
  trailerKey: string | null;
  cast: { id: number; name: string; character: string | null; episodes: number; profilePath: string | null }[];
  where: { link: string | null; flatrate: Provider[]; free: Provider[]; rent: Provider[]; buy: Provider[] };
  recommendations: { id: number; name: string; posterPath: string | null; firstAirDate: string; vote: number; palette: PosterPalette | null }[];
};

export type BrowseShow = {
  id: number;
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
  firstAirDate: string;
  lastAirDate: string | null;
  status: string;
  seasons: number;
  genre: string | null;
  network: string | null;
  nextEpisode: EpisodeRef | null;
  color: string | null;
  services: Provider[];
};

export type BrowseMovie = { id: number; title: string; posterPath: string | null; releaseDate: string; runtime: number | null; genre: string | null; color: string | null; services: Provider[] };

export const SHOWS = showsJson as unknown as Show[];
export const BROWSE = browseJson as unknown as BrowseShow[];
export const MOVIES = moviesJson as unknown as BrowseMovie[];
export const showById = (id: number) => SHOWS.find((s) => s.id === id);

/* ───────── scores (invented, plausible; the real ones come from MDBList, shows-level) ───────── */

export type Score = { value: number | null; count: number | null; faded: boolean };
export type ShowScores = { tomatometer: Score; popcornmeter: Score; imdb: Score; metacritic: Score; tmdb: Score };
const s = (value: number, count: number): Score => ({ value, count, faded: false });
const none: Score = { value: null, count: null, faded: false };

const SCORES: Record<number, [number, number, number, number, number, number, number, number]> = {
  // id: tomatometer %, critic reviews, popcornmeter %, ratings (bucketed), imdb, votes, metacritic, critics
  136315: [93, 470, 79, 10000, 8.5, 330000, 83, 40],
  95396: [97, 356, 93, 25000, 8.7, 590000, 84, 51],
  114461: [83, 214, 63, 5000, 7.2, 152000, 66, 37],
  95480: [98, 288, 91, 10000, 8.1, 118000, 85, 22],
  126308: [99, 312, 93, 25000, 8.6, 292000, 87, 37],
  83867: [96, 297, 90, 10000, 8.4, 160000, 83, 43],
  100088: [96, 365, 86, 25000, 8.7, 640000, 84, 60],
  106379: [94, 268, 89, 10000, 8.3, 310000, 81, 43],
  125935: [98, 240, 93, 10000, 7.6, 62000, 85, 25],
  111803: [90, 301, 72, 10000, 7.9, 305000, 82, 40],
  97546: [91, 417, 83, 25000, 8.8, 360000, 71, 47],
  94997: [83, 360, 73, 25000, 8.4, 480000, 69, 45],
  202411: [85, 120, 71, 2500, 7.4, 28000, 69, 21],
  119051: [73, 316, 80, 25000, 8.1, 520000, 71, 40],
  76331: [95, 480, 89, 25000, 8.8, 600000, 82, 60],
  82856: [85, 420, 82, 25000, 8.6, 640000, 70, 40],
};

/** Scores for a fixture show; recommendations (no data) get a deterministic spread derived from TMDB's vote average. */
export function scoresFor(id: number, vote = 7.4): ShowScores {
  const row = SCORES[id];
  if (row) return { tomatometer: s(row[0], row[1]), popcornmeter: s(row[2], row[3]), imdb: s(row[4], row[5]), metacritic: s(row[6], row[7]), tmdb: s(Math.round(row[4] * 10 - 3), Math.round(row[5] / 40)) };
  const j = (id * 7919) % 11;
  const rt = Math.min(99, Math.round(vote * 10 + 6 + j - 5));
  return { tomatometer: s(rt, 60 + j * 23), popcornmeter: s(Math.min(98, Math.round(vote * 10 - 3 + j - 5)), 2500), imdb: s(Math.round(vote * 10 + 2) / 10, 12000 + j * 7000), metacritic: none, tmdb: s(Math.round(vote * 10), 900) };
}

/** Same idea for the movie side's static posters (just so the cards look like the real ones). */
export function movieScores(id: number): ShowScores {
  const j = (id * 7919) % 17;
  return { tomatometer: s(62 + j * 2, 80 + j * 17), popcornmeter: s(58 + j * 2, 2500), imdb: s(Math.round(58 + j * 1.6) / 10, 30000 + j * 9000), metacritic: none, tmdb: none };
}

/* ───────── labels ───────── */

const year = (d: string | null) => (d ? d.slice(0, 4) : null);

/** Seasons that have aired (date today or earlier) and have episodes. */
export const airedSeasons = <T extends { airDate: string | null; episodes: number }>(seasons: T[], today = TODAY) => seasons.filter((x) => x.airDate && x.airDate <= today && x.episodes > 0);

export const seasonsLabel = (n: number) => `${n} ${n === 1 ? "season" : "seasons"}`;

export const statusLabel = (status: string) => (status === "Returning Series" ? "Returning series" : status);

/** "2022–2026", "2022", "2024–present". An ended or canceled show closes its range; anything else is still running. */
export function yearsRunning(show: Pick<Show, "firstAirDate" | "lastAirDate" | "status">): string {
  const a = year(show.firstAirDate);
  if (!a) return "";
  if (show.status === "Ended" || show.status === "Canceled") {
    const b = year(show.lastAirDate);
    return b && b !== a ? `${a}–${b}` : a;
  }
  return `${a}–present`;
}

/** The season the show is on / coming back with: its next unaired season, if TMDB lists one. */
export function nextSeason(show: Pick<Show, "seasons" | "nextEpisode" | "status">, today = TODAY): { number: number; date: string | null } | null {
  if (show.nextEpisode && show.nextEpisode.airDate > today) return { number: show.nextEpisode.season, date: show.nextEpisode.airDate };
  const unaired = show.seasons.filter((x) => !x.airDate || x.airDate > today).sort((a, b) => a.number - b.number)[0];
  if (unaired && (show.status === "Returning Series" || show.status === "In Production")) return { number: unaired.number, date: unaired.airDate };
  return null;
}

/** "Season 3 premieres Mar 4", "Season 2 premieres Jan 20, 2027", "Season 3 announced · date TBA", else "Latest season Jun 25, 2026". */
export function seasonLine(show: Show, today = TODAY): string {
  const next = nextSeason(show, today);
  if (next) {
    const first = show.nextEpisode?.season === next.number && show.nextEpisode.episode > 1;
    if (next.date && first) return `Season ${next.number} returns ${fmtShort(next.date, today)}`;
    if (next.date) return `Season ${next.number} premieres ${fmtShort(next.date, today)}`;
    return `Season ${next.number} announced · date TBA`;
  }
  const last = show.lastEpisode?.airDate ?? show.lastAirDate;
  return last ? `Latest season ${fmtDate(last)}` : "";
}

export const seasonsEpisodes = (show: Show, today = TODAY) => {
  const aired = airedSeasons(show.seasons, today);
  return { seasons: aired.length, episodes: aired.reduce((n, x) => n + x.episodes, 0) };
};

/** The chip on a poster: the next season / episode date when one is announced, else the latest season and when it last aired. */
export function showChip(show: Pick<BrowseShow, "nextEpisode" | "lastAirDate" | "seasons">, today = TODAY): string {
  if (show.nextEpisode && show.nextEpisode.airDate > today) return `S${show.nextEpisode.season} · ${fmtShort(show.nextEpisode.airDate, today)}`;
  return show.lastAirDate ? `S${show.seasons} · ${fmtShort(show.lastAirDate, today)}` : "New";
}

/* ───────── where to watch (our service model, from TMDB's US providers) ───────── */

/** A TMDB provider → one clean service row. "… Amazon Channel" and "… with Ads" duplicates are folded away. */
const SKIP = /amazon channel|roku premium|with ads|standard with/i;
const NAME: Record<string, string> = { "Disney Plus": "Disney+", "Amazon Prime Video": "Prime Video", "Amazon Video": "Prime Video", "Paramount Plus": "Paramount+", "HBO Max": "HBO Max" };
const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const HOST: Record<string, (q: string) => string> = {
  hulu: (q) => `https://www.hulu.com/search?q=${q}`,
  "disney": (q) => `https://www.disneyplus.com/search?q=${q}`,
  "apple-tv": (q) => `https://tv.apple.com/search?term=${q}`,
  "prime-video": (q) => `https://www.amazon.com/s?k=${q}&i=instant-video`,
  netflix: (q) => `https://www.netflix.com/search?q=${q}`,
  "hbo-max": (q) => `https://play.max.com/search?q=${q}`,
};

export function whereGroups(show: Pick<Show, "name" | "where">): WhereGroup[] {
  const q = encodeURIComponent(show.name);
  const row = (p: Provider) => {
    const name = NAME[p.name] ?? p.name;
    const key = slug(name === "Disney+" ? "disney" : name);
    const direct = HOST[key];
    return { key, name, logoPath: p.logoPath, url: direct ? direct(q) : (show.where.link ?? "https://www.themoviedb.org"), direct: !!direct };
  };
  const clean = (list: Provider[]) => {
    const seen = new Set<string>();
    return list
      .filter((p) => !SKIP.test(p.name))
      .map(row)
      .filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
  };
  const groups: WhereGroup[] = [
    { type: "stream", services: clean(show.where.flatrate) },
    { type: "free", services: clean(show.where.free) },
    { type: "rent", services: clean(show.where.rent) },
    { type: "buy", services: clean(show.where.buy) },
  ];
  return groups.filter((g) => g.services.length > 0);
}

/** "Streaming on Hulu, Disney+ +1" (first three subscription / free services). */
export function streamingLine(show: Pick<Show, "name" | "where">): string {
  const g = whereGroups(show);
  const names = g.filter((x) => x.type === "stream" || x.type === "free").flatMap((x) => x.services.map((v) => v.name));
  if (names.length) return `Streaming on ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}`;
  const pay = g.flatMap((x) => x.services.map((v) => v.name));
  return pay.length ? `Rent or buy on ${[...new Set(pay)].slice(0, 3).join(", ")}` : "Not streaming in the US";
}
