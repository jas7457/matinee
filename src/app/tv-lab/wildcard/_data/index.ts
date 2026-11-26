/**
 * Static fixtures for the mockup: TMDB JSON saved once (see fetch-fixtures.ts) plus hard-coded, plausible show-level scores.
 * Nothing here is fetched at request time, and "today" is pinned so the pages stay static.
 */
import moviesJson from "./movies.json";
import showsJson from "./shows.json";

export const TODAY = "2026-11-26";

export type Score = { value: number | null; count: number | null; faded: boolean };
export type Provider = { name: string; logoPath: string | null };

export type Show = {
  id: number;
  name: string;
  tagline: string | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  palette: { dominant: string; accent: string; shadow: string } | null;
  firstAirDate: string;
  lastAirDate: string | null;
  status: string;
  inProduction: boolean;
  seasons: number;
  episodes: number;
  runtime: number | null;
  networks: string[];
  genres: string[];
  creators: { id: number; name: string }[];
  language: string;
  certification: string | null;
  nextEpisode: { airDate: string; season: number; episode: number } | null;
  lastEpisode: { airDate: string; season: number; episode: number } | null;
  seasonList: { n: number; airDate: string | null; episodes: number }[];
  imdbId: string | null;
  homepage: string | null;
  trailerKey: string | null;
  providers: Provider[];
  providerAll: { stream: Provider[]; buy: Provider[] };
  cast: { id: number; name: string; profilePath: string | null; character: string | null; episodes: number }[];
};

type Scores = { t: [number, number]; p: [number, number]; i: [number, number]; mc?: number };

/** Plausible show-level scores (invented for the mockup). t = Tomatometer (value, reviews), p = Popcornmeter, i = IMDb. */
const SCORES: Record<number, Scores> = {
  136315: { t: [93, 470], p: [79, 10000], i: [8.5, 330000], mc: 83 },
  95396: { t: [97, 380], p: [94, 25000], i: [8.7, 540000], mc: 86 },
  107113: { t: [91, 310], p: [88, 10000], i: [8.1, 190000], mc: 76 },
  95480: { t: [97, 280], p: [93, 5000], i: [8.2, 120000], mc: 84 },
  126308: { t: [99, 360], p: [93, 25000], i: [8.6, 270000], mc: 87 },
  83867: { t: [96, 300], p: [92, 10000], i: [8.4, 230000], mc: 86 },
  111803: { t: [88, 390], p: [73, 25000], i: [7.9, 220000], mc: 78 },
  125935: { t: [97, 250], p: [88, 5000], i: [7.7, 70000], mc: 82 },
  100088: { t: [96, 420], p: [87, 25000], i: [8.7, 650000], mc: 84 },
  76331: { t: [95, 520], p: [89, 25000], i: [8.8, 560000], mc: 84 },
  97546: { t: [92, 480], p: [93, 25000], i: [8.8, 380000], mc: 71 },
  106379: { t: [94, 410], p: [91, 10000], i: [8.3, 260000], mc: 80 },
  108978: { t: [95, 330], p: [91, 10000], i: [8.1, 190000], mc: 74 },
  124101: { t: [98, 300], p: [93, 5000], i: [8.0, 80000], mc: 86 },
  250307: { t: [97, 190], p: [96, 5000], i: [8.6, 90000], mc: 88 },
  125988: { t: [96, 230], p: [88, 5000], i: [8.1, 120000], mc: 80 },
  94605: { t: [100, 140], p: [97, 10000], i: [9.0, 230000], mc: 90 },
  249042: { t: [97, 260], p: [86, 10000], i: [7.9, 120000], mc: 83 },
};

/** Hand-written extras: typical episode length (TMDB leaves episode_run_time empty), direct links (Streaming Availability) and gaps. */
const EXTRA: Record<number, { runtime?: number; direct?: Record<string, string>; basedOn?: string }> = {
  136315: { runtime: 38, direct: { Hulu: "https://www.hulu.com/series/the-bear", "Disney+": "https://www.disneyplus.com/browse/entity-the-bear" } },
  95396: { runtime: 50, direct: { "Apple TV": "https://tv.apple.com/us/show/severance/umc.cmc.1srk2goyh2q2zdxcx605w8vtx" } },
  107113: { runtime: 38, direct: { Hulu: "https://www.hulu.com/series/only-murders-in-the-building", "Disney+": "https://www.disneyplus.com/browse/entity-only-murders-in-the-building" } },
  95480: { runtime: 45, basedOn: "Mick Herron’s novels" },
  125935: { runtime: 22 },
  250307: { runtime: 52 },
};

const PROVIDER_PAGE = (id: number) => `https://www.themoviedb.org/tv/${id}/watch?locale=US`;

function sv(v: [number, number] | undefined, floor: number): Score {
  return v ? { value: v[0], count: v[1], faded: v[1] < floor } : { value: null, count: null, faded: false };
}

export function showScores(id: number) {
  const s = SCORES[id];
  return { tomatometer: sv(s?.t, 20), popcornmeter: sv(s?.p, 500), imdb: sv(s?.i, 1000), metacritic: s?.mc ?? null };
}

const CLEAN: Record<string, string> = { "Disney Plus": "Disney+", "Amazon Prime Video": "Prime Video", "Peacock Premium": "Peacock", "Apple TV Plus": "Apple TV" };
const clean = (p: Provider): Provider => ({ ...p, name: CLEAN[p.name] ?? p.name });
const SHOWS = Object.fromEntries(
  Object.entries(showsJson as unknown as Record<string, Show>).map(([k, s]) => [k, { ...s, providers: s.providers.map(clean), providerAll: { stream: s.providerAll.stream.map(clean), buy: s.providerAll.buy.map(clean) } }]),
) as Record<string, Show>;
export const SHOW_IDS = Object.keys(SHOWS).map(Number);
/** The three with a full page (cast, trailer, etc.). */
export const FULL_IDS = [136315, 95396, 107113];

export function getShow(id: number): Show | null {
  const s = SHOWS[String(id)];
  if (!s) return null;
  const x = EXTRA[id];
  return { ...s, runtime: x?.runtime ?? s.runtime };
}
export const allShows = () => SHOW_IDS.map((id) => getShow(id)!);

/** Where to watch: one row per service, the whole row a link (direct when we have it, else TMDB's watch page). */
export function showOffers(show: Show) {
  const direct = EXTRA[show.id]?.direct ?? {};
  const rows = show.providerAll.stream.map((p) => ({ name: p.name, logoPath: p.logoPath, label: "Stream", url: direct[p.name] ?? PROVIDER_PAGE(show.id), direct: !!direct[p.name] }));
  const seen = new Set(rows.map((r) => r.name));
  const buy = show.providerAll.buy.filter((p) => !seen.has(p.name)).slice(0, 2).map((p) => ({ name: p.name, logoPath: p.logoPath, label: "Buy", url: PROVIDER_PAGE(show.id), direct: false }));
  return [...rows, ...buy];
}
export const basedOn = (id: number) => EXTRA[id]?.basedOn ?? null;

/* ───────── movies (static posters for the movie side) ───────── */
export type MovieFx = { id: number; title: string; posterPath: string | null; color: string | null; releaseDate: string; runtime: number; genre: string | null; providers: Provider[] };
const MOVIE_SCORES: Record<number, Scores> = {
  1233413: { t: [97, 420], p: [96, 10000], i: [7.5, 210000] },
  937287: { t: [87, 360], p: [85, 25000], i: [7.2, 190000] },
  693134: { t: [92, 540], p: [95, 25000], i: [8.5, 600000] },
  1064213: { t: [93, 380], p: [76, 10000], i: [7.5, 230000] },
  549509: { t: [93, 340], p: [71, 5000], i: [7.2, 160000] },
  402431: { t: [88, 420], p: [96, 25000], i: [7.3, 140000] },
  426063: { t: [85, 400], p: [80, 10000], i: [6.9, 150000] },
  974576: { t: [93, 310], p: [83, 10000], i: [7.4, 170000] },
  661539: { t: [82, 330], p: [84, 10000], i: [7.3, 120000] },
  986056: { t: [88, 330], p: [83, 10000], i: [7.1, 110000] },
  1084199: { t: [93, 280], p: [78, 5000], i: [6.9, 90000] },
  1241982: { t: [61, 250], p: [88, 10000], i: [6.7, 80000] },
};
export function allMovies() {
  return Object.values(moviesJson as unknown as Record<string, MovieFx>).map((m) => {
    const s = MOVIE_SCORES[m.id];
    return { ...m, tomatometer: sv(s?.t, 20), popcornmeter: sv(s?.p, 500), imdb: sv(s?.i, 1000) };
  });
}

/* ───────── dates ───────── */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dShort = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}${y !== Number(TODAY.slice(0, 4)) ? `, ${y}` : ""}`;
};
export const dFull = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
};
const yr = (d: string | null) => (d ? d.slice(0, 4) : null);

/** "2022–2026", "2024–present", "2025". */
export function yearsRunning(s: Pick<Show, "firstAirDate" | "lastAirDate" | "status">) {
  const a = yr(s.firstAirDate)!;
  const live = s.status === "Returning Series" || s.status === "In Production" || s.status === "Planned";
  const end = yr(s.lastAirDate);
  if (live) return `${a}–present`;
  return !end || end === a ? a : `${a}–${end}`;
}

/** The status TMDB gives, in our words. */
export const statusLabel = (s: Pick<Show, "status" | "inProduction">) =>
  s.status === "Returning Series" ? "Returning series" : s.status === "Canceled" ? "Canceled" : s.status === "Ended" ? "Ended" : s.status === "In Production" ? "In production" : s.status;

/** The one line about what's next: "Season 6 premieres Dec 8", "Season 3 in production", "Latest season Jun 25, 2026". */
export function nextLine(s: Show): { text: string; upcoming: boolean } {
  const latest = s.seasonList.filter((x) => x.airDate && x.airDate <= TODAY).at(-1);
  if (s.nextEpisode) {
    const first = s.nextEpisode.episode === 1;
    const when = dShort(s.nextEpisode.airDate);
    return { text: first ? `Season ${s.nextEpisode.season} premieres ${when}` : `New episode ${when}`, upcoming: true };
  }
  if (s.status === "Returning Series" && s.seasonList.some((x) => !x.airDate || x.airDate > TODAY)) return { text: `Season ${s.seasons} in production`, upcoming: true };
  if (latest?.airDate) return { text: `Latest season ${dFull(latest.airDate)}`, upcoming: false };
  return { text: "", upcoming: false };
}
