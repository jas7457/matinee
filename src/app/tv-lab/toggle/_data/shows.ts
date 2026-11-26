/**
 * Static fixtures for the TV lab: TMDB `/tv/{id}` saved once (see fetch-fixtures.ts) plus hard-coded show-level scores and
 * direct watch links. Nothing here touches an API at request time.
 */
import type { PosterPalette } from "@/lib/poster-color";
import type { ScoreView } from "@/lib/movies-query";
import type { WhereGroup } from "@/lib/movies-query";
import bear from "./show-136315.json";
import severance from "./show-95396.json";
import omitb from "./show-107113.json";
import browseTv from "./browse-tv.json";
import browseMovies from "./browse-movies.json";

export type Provider = { name: string; logoPath: string };
export type Show = {
  id: number;
  name: string;
  originalName: string;
  originalLanguage: string;
  tagline: string;
  overview: string;
  status: string;
  type: string;
  firstAirDate: string;
  lastAirDate: string;
  numberOfSeasons: number;
  numberOfEpisodes: number;
  posterPath: string;
  backdropPath: string;
  genres: string[];
  networks: { name: string; logoPath: string | null }[];
  createdBy: { id: number; name: string }[];
  productionCompanies: string[];
  imdbId: string | null;
  homepage: string | null;
  seasons: { n: number; episodes: number; airDate: string | null }[];
  nextEpisodeToAir: { airDate: string; season: number; episode: number } | null;
  lastEpisodeToAir: { airDate: string; season: number; episode: number } | null;
  contentRating: string | null;
  trailerKey: string | null;
  cast: { id: number; name: string; character: string | null; profilePath: string | null; episodes: number }[];
  providers: { link: string | null; flatrate: Provider[]; free: Provider[]; rent: Provider[]; buy: Provider[] };
  recommendations: { id: number; name: string; posterPath: string | null; year: string }[];
  palette: PosterPalette | null;
};

/** Hard-coded, plausible show-level scores (MDBList would supply these for real). */
export type Scores = { tomatometer: ScoreView; popcornmeter: ScoreView; imdb: ScoreView; metacritic: number | null; tmdb: { value: number; count: number } | null };
const sv = (value: number, count: number): ScoreView => ({ value, count, faded: false });

type Fixture = { show: Show; scores: Scores; /** Typical episode length, minutes (TMDB's episode_run_time is empty now). */ runtime: number; /** Direct links to the service's page (hard-coded: Streaming Availability would supply these). */ direct: Record<string, string> };

export const FIXTURES: Record<number, Fixture> = {
  136315: {
    show: bear as Show,
    scores: { tomatometer: sv(93, 470), popcornmeter: sv(79, 10000), imdb: { value: 8.5, count: 330000, faded: false }, metacritic: 83, tmdb: { value: 82, count: 2900 } },
    runtime: 35,
    direct: {},
  },
  95396: {
    show: severance as Show,
    scores: { tomatometer: sv(97, 330), popcornmeter: sv(94, 25000), imdb: { value: 8.7, count: 560000, faded: false }, metacritic: 86, tmdb: { value: 84, count: 4100 } },
    runtime: 50,
    direct: { "apple-tv": "https://tv.apple.com/show/umc.cmc.1srk2goyh2q2zdxcx605w8vtx" },
  },
  107113: {
    show: omitb as Show,
    scores: { tomatometer: sv(88, 262), popcornmeter: sv(86, 10000), imdb: { value: 8.1, count: 168000, faded: false }, metacritic: 74, tmdb: { value: 82, count: 1900 } },
    runtime: 35,
    direct: { hulu: "https://www.hulu.com/series/only-murders-in-the-building-ef31c7e1-cd0f-4e07-848d-1cbfedb50ddf" },
  },
};
/** "Today" for the mock is fixed, so pages need no clock. */
export const TODAY = "2026-11-26";
export const SHOW_IDS = Object.keys(FIXTURES).map(Number);

/* ───────── services: TMDB lists "Netflix Standard with Ads", "Paramount Plus Premium"… one logo per brand ───────── */

const BRANDS: [RegExp, string, string][] = [
  [/^netflix/i, "netflix", "Netflix"],
  [/^amazon prime|^prime video/i, "prime-video", "Prime Video"],
  [/^apple tv( amazon| plus|$| channel)|^apple tv\+?$/i, "apple-tv", "Apple TV"],
  [/^disney/i, "disney-plus", "Disney+"],
  [/^hulu/i, "hulu", "Hulu"],
  [/^(hbo )?max|^hbo/i, "hbo-max", "HBO Max"],
  [/^paramount/i, "paramount-plus", "Paramount+"],
  [/^peacock/i, "peacock", "Peacock"],
  [/^crunchyroll/i, "crunchyroll", "Crunchyroll"],
  [/^tubi/i, "tubi", "Tubi"],
];

export function brandOf(name: string): { key: string; name: string } | null {
  const b = BRANDS.find(([re]) => re.test(name.trim()));
  return b ? { key: b[1], name: b[2] } : null;
}

type Svc = { key: string; name: string; logoPath: string | null };
export function uniqueBrands(list: Provider[]): Svc[] {
  const seen = new Set<string>();
  const out: Svc[] = [];
  for (const p of list) {
    const b = brandOf(p.name);
    if (!b || seen.has(b.key)) continue;
    seen.add(b.key);
    out.push({ ...b, logoPath: p.logoPath });
  }
  return out;
}

/** The show's "where to watch" in the movie page's shape (WhereGroup), so the sidebar component is reused as is. */
export function whereOf(f: Fixture): WhereGroup[] {
  const { show, direct } = f;
  const fallback = show.providers.link ?? `https://www.themoviedb.org/tv/${show.id}/watch?locale=US`;
  const group = (type: WhereGroup["type"], list: Provider[]): WhereGroup | null => {
    const services = uniqueBrands(list).map((s) => ({ ...s, url: direct[s.key] ?? fallback, direct: !!direct[s.key] }));
    return services.length ? { type, services } : null;
  };
  return [group("stream", show.providers.flatrate), group("free", show.providers.free), group("rent", show.providers.rent), group("buy", show.providers.buy)].filter((g): g is WhereGroup => !!g);
}

/* ───────── derived text ───────── */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 8" */
export const fmtMd = (d: string) => {
  const [, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}`;
};

const ended = (s: Pick<Show, "status">) => s.status === "Ended" || s.status === "Canceled";

/** "2022–2026" (ended), "2024–present" (running). A single-season show that ended the year it began is just "2024". */
export function yearsRunning(s: Pick<Show, "status" | "firstAirDate" | "lastAirDate" | "seasons">): string {
  const a = s.firstAirDate.slice(0, 4);
  if (!ended(s)) return `${a}–present`;
  const z = s.lastAirDate.slice(0, 4);
  return a === z ? a : `${a}–${z}`;
}

export const STATUS_LABEL: Record<string, string> = { "Returning Series": "Returning series", Ended: "Ended", Canceled: "Canceled", "In Production": "In production", Planned: "Planned", Pilot: "Pilot" };

/** Seasons that have aired or have a date (an announced season with no episodes yet isn't counted). */
export const seasonsAired = (s: Pick<Show, "seasons">) => s.seasons.filter((x) => x.episodes > 0).length;
export const episodesAired = (s: Pick<Show, "seasons" | "numberOfEpisodes">, today = "2026-11-26") => s.seasons.filter((x) => x.airDate && x.airDate <= today).reduce((a, x) => a + x.episodes, 0) || s.numberOfEpisodes;

/** "5 seasons · 46 episodes" */
export function seasonsLine(s: Show): string {
  const n = s.numberOfSeasons - (s.seasons.some((x) => x.episodes === 0) ? 1 : 0);
  return `${n} ${n === 1 ? "season" : "seasons"} · ${s.numberOfEpisodes} episodes`;
}

/** The upcoming season, if TMDB knows one: { n, date | null }. */
export function upcomingSeason(s: Show): { n: number; date: string | null } | null {
  if (s.nextEpisodeToAir && s.nextEpisodeToAir.episode === 1) return { n: s.nextEpisodeToAir.season, date: s.nextEpisodeToAir.airDate };
  const pending = s.seasons.find((x) => x.episodes === 0);
  return pending ? { n: pending.n, date: pending.airDate } : null;
}

/** The status line: "Season 6 premieres Dec 8", "Latest season Jun 25, 2026", "Season 3 in production · date to be announced". */
export function statusLine(s: Show): { label: string; detail: string } {
  const label = STATUS_LABEL[s.status] ?? s.status;
  const next = upcomingSeason(s);
  if (next?.date) return { label, detail: `Season ${next.n} premieres ${fmtMd(next.date)}` };
  if (next) return { label, detail: `Season ${next.n} in production` };
  const latest = s.seasons.filter((x) => x.airDate).at(-1);
  return { label, detail: latest ? `Latest season ${fmtDate(latest.airDate!)}` : "" };
}

function fmtDate(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}
export { fmtDate };

/* ───────── browse grids ───────── */

/** A card in the TV browse grid. */
export type TvCardData = {
  id: number;
  name: string;
  posterPath: string;
  chip: string;
  sub: string;
  scores: { tomatometer: ScoreView; popcornmeter: ScoreView; imdb: ScoreView };
  services: Svc[];
  /** Fixture shows open their page; the rest are static posters. */
  href: string | null;
  palette: string | null;
  /** Date of the latest aired season and of the announced next one (for the New seasons / Coming soon sections). */
  latest: string | null;
  next: string | null;
  upcoming: boolean;
};

/** Deterministic, plausible-looking scores for the non-fixture posters (derived from TMDB's vote average). */
function fakeScores(avg: number, votes: number, seed: number) {
  const j = (seed % 7) - 3;
  return {
    tomatometer: sv(Math.min(99, Math.max(48, Math.round(avg * 10 + 6 + j))), 40 + (seed % 300)),
    popcornmeter: sv(Math.min(99, Math.max(45, Math.round(avg * 10 + 2 - j))), 5000),
    imdb: { value: Math.min(9.4, Math.max(5.4, Math.round((avg - 0.1 + j / 30) * 10) / 10)), count: Math.max(2000, votes * 40), faded: false },
  };
}

type BrowseShow = (typeof browseTv)[number];
const chipOf = (s: { status: string; seasons: number; next: { airDate: string; season: number } | null; latestSeasonDate: string | null }) =>
  s.next ? `S${s.next.season} · ${fmtMd(s.next.airDate)}` : s.latestSeasonDate ? `S${s.seasons} · ${fmtMd(s.latestSeasonDate)}` : `S${s.seasons}`;

export function tvCards(): TvCardData[] {
  const fx = SHOW_IDS.map((id): TvCardData => {
    const { show, scores } = FIXTURES[id];
    const up = upcomingSeason(show);
    const latest = show.seasons.filter((x) => x.airDate).at(-1);
    return {
      id,
      name: show.name,
      posterPath: show.posterPath,
      chip: up?.date ? `S${up.n} · ${fmtMd(up.date)}` : latest ? `S${show.seasons.filter((x) => x.episodes > 0).length} · ${fmtMd(latest.airDate!)}` : "",
      sub: `${yearsRunning(show)} · ${show.genres[0]}`,
      scores,
      services: uniqueBrands(show.providers.flatrate).slice(0, 3),
      href: `/tv-lab/toggle/show/${id}`,
      palette: show.palette?.dominant ?? null,
      latest: latest?.airDate ?? null,
      next: up?.date ?? null,
      upcoming: !!up?.date && up.date > TODAY,
    };
  });
  const rest = (browseTv as BrowseShow[])
    .filter((s) => !SHOW_IDS.includes(s.id))
    .map((s) => ({ ...s, services: uniqueBrands(s.services) }))
    .filter((s) => s.services.length > 0)
    .map(
      (s): TvCardData => ({
        id: s.id,
        name: s.name,
        posterPath: s.posterPath,
        chip: chipOf(s),
        sub: `${yearsRunning({ status: s.status, firstAirDate: s.firstAirDate, lastAirDate: s.lastAirDate ?? s.firstAirDate, seasons: [] })} · ${s.genre ?? "Drama"}`,
        scores: fakeScores(s.voteAverage, s.voteCount, s.id),
        services: s.services.slice(0, 3),
        href: null,
        palette: null,
        latest: s.latestSeasonDate,
        next: s.next?.airDate ?? null,
        upcoming: !!s.next && s.next.airDate > TODAY,
      }),
    );
  return [...fx, ...rest];
}

export type MovieCardData = { id: number; title: string; posterPath: string; chip: string; sub: string; scores: TvCardData["scores"]; services: Svc[] };
export function movieCards(): MovieCardData[] {
  return browseMovies
    .map((m) => ({ ...m, services: uniqueBrands(m.services) }))
    .filter((m) => m.services.length > 0)
    .map((m) => ({
      id: m.id,
      title: m.title,
      posterPath: m.posterPath,
      chip: fmtMd(m.releaseDate.slice(0, 10)),
      sub: [m.runtime ? `${Math.floor(m.runtime / 60)}h ${String(m.runtime % 60).padStart(2, "0")}m` : null, m.genre].filter(Boolean).join(" · "),
      scores: fakeScores(m.voteAverage, m.voteCount, m.id),
      services: m.services.slice(0, 3),
    }));
}
