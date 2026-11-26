/**
 * Static fixtures for the tv-lab "tabs" mockup. TMDB data was fetched once (see fetch-fixtures.ts); nothing here hits an API.
 * Scores are hard-coded / derived: this is a design mockup, not real MDBList data.
 */
import type { ScoreView } from "@/lib/movies-query";
import movieData from "./movies.json";
import browseData from "./browse.json";
import showData from "./shows.json";

export type Provider = { id: number; name: string; logo: string | null; type: string };
export type Show = (typeof showData)[number];
export type Scores = { tomatometer: ScoreView; popcornmeter: ScoreView; imdb: ScoreView; metacritic?: { value: number; count: number } };

const ok = (value: number, count: number): ScoreView => ({ value, count, faded: false });

/** Show-level scores, hard-coded (The Bear's are the ones from the brief). */
export const SHOW_SCORES: Record<number, Scores> = {
  136315: { tomatometer: ok(93, 470), popcornmeter: ok(79, 10000), imdb: ok(8.5, 330000), metacritic: { value: 83, count: 24 } },
  95396: { tomatometer: ok(97, 372), popcornmeter: ok(93, 25000), imdb: ok(8.7, 590000), metacritic: { value: 86, count: 31 } },
  117488: { tomatometer: ok(89, 412), popcornmeter: ok(71, 10000), imdb: ok(7.9, 178000), metacritic: { value: 79, count: 28 } },
};

/** Cards: scores derived from TMDB's vote average, so a grid of posters looks plausible. */
function derivedScores(id: number, voteAverage: number, voteCount: number): Scores {
  const t = Math.min(99, Math.max(40, Math.round(voteAverage * 10 + 6 - (id % 9))));
  const p = Math.min(98, Math.max(35, Math.round(voteAverage * 10 - 4 + (id % 11))));
  return {
    tomatometer: ok(t, 40 + (voteCount % 380)),
    popcornmeter: ok(p, voteCount > 4000 ? 25000 : 5000),
    imdb: ok(Math.round(voteAverage * 10) / 10, Math.round(voteCount * 28)),
  };
}

const JUNK = /Amazon Channel|Standard with Ads|with Ads|YouTube TV|fuboTV|Philo|Spectrum|Premium Plus|Essential|Store|Google Play|Fandango At Home Free|YouTube Free/i;
/** TMDB lists one service several ways; keep one logo per service, subscription first. */
export function cleanProviders(where: Provider[]): Provider[] {
  const seen = new Set<string>();
  const out: Provider[] = [];
  for (const p of where) {
    if (p.type !== "stream" && p.type !== "free") continue;
    if (JUNK.test(p.name)) continue;
    const base = p.name.replace(/\s*(Plus|\+)$/i, "").toLowerCase();
    if (seen.has(base)) continue;
    seen.add(base);
    out.push(p);
  }
  return out;
}

export type BrowseItem = {
  id: number;
  title: string;
  posterPath: string;
  chip: string;
  sub: string;
  scores: Scores;
  logos: Provider[];
  /** Only the three fixture shows have a page. */
  href?: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtShortDate = (d: string) => {
  const [, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}`;
};
export const fmtLongDate = (d: string) => `${fmtShortDate(d)}, ${d.slice(0, 4)}`;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const fmtWeekday = (d: string) => `${WEEKDAYS[new Date(`${d}T12:00:00Z`).getUTCDay()]}, ${fmtShortDate(d)}`;

export const TODAY = "2026-11-26";
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** "2022–2026" / "2024–present" (still running) / "2019" (one year). */
export function yearsRunning(firstAir: string, lastAir: string | null, ended: boolean): string {
  const a = firstAir.slice(0, 4);
  const b = (lastAir ?? firstAir).slice(0, 4);
  if (!ended) return `${a}–present`;
  return a === b ? a : `${a}–${b}`;
}

export function statusLabel(status: string, inProduction: boolean): string {
  if (status === "Ended") return "Ended";
  if (status === "Canceled") return "Canceled";
  if (status === "Returning Series") return inProduction ? "Returning series" : "Returning series";
  return status;
}

const FIXTURE_IDS = new Set(showData.map((s) => s.id));

type Rowish = { id: number; name: string; posterPath: string; firstAirDate: string; lastAirDate: string | null; status: string; seasons: number; nextAirDate: string | null; latestSeasonAir: string | null; genre: string | null; voteAverage: number; voteCount: number; where: Provider[] };

function showCard(r: Rowish, extraChip?: string): BrowseItem {
  const ended = r.status === "Ended" || r.status === "Canceled";
  let chip = extraChip;
  if (!chip) {
    if (r.nextAirDate && daysBetween(TODAY, r.nextAirDate) <= 7) chip = `New ep ${fmtShortDate(r.nextAirDate)}`;
    else if (r.latestSeasonAir) chip = `S${r.seasons} · ${fmtShortDate(r.latestSeasonAir)}`;
    else chip = ended ? "Ended" : `S${r.seasons}`;
  }
  return {
    id: r.id,
    title: r.name,
    posterPath: r.posterPath,
    chip,
    sub: [`${r.seasons} ${r.seasons === 1 ? "season" : "seasons"}`, r.genre].filter(Boolean).join(" · "),
    scores: SHOW_SCORES[r.id] ?? derivedScores(r.id, r.voteAverage, r.voteCount),
    logos: cleanProviders(r.where).slice(0, 3),
    href: FIXTURE_IDS.has(r.id) ? `/tv-lab/tabs/show/${r.id}` : undefined,
  };
}

const cardOfFixture = (s: Show): Rowish => ({
  id: s.id,
  name: s.name,
  posterPath: s.posterPath!,
  firstAirDate: s.firstAirDate,
  lastAirDate: s.lastAirDate,
  status: s.status,
  seasons: s.seasons,
  nextAirDate: s.nextEpisode?.airDate ?? null,
  latestSeasonAir: [...s.seasonList].reverse().find((x) => x.airDate)?.airDate ?? null,
  genre: s.genres[0] ?? null,
  voteAverage: 8.2,
  voteCount: 5000,
  where: s.where,
});

const DROP = new Set(["Strike Back", "Eureka", "Two and a Half Men", "The Mentalist", "Banshee", "Person of Interest", "New Girl", "Phineas and Ferb", "Supernatural", "Community", "Family Guy", "South Park"]);
/** A season dated in the future isn't the latest one yet: it's the premiere TMDB lists as next. */
function settled(r: Rowish): Rowish {
  if (r.latestSeasonAir && r.latestSeasonAir > TODAY) return { ...r, seasons: r.seasons - 1, latestSeasonAir: r.seasons - 1 === 1 ? r.firstAirDate : null };
  return r;
}
const POOL: Rowish[] = [...showData.map(cardOfFixture), ...browseData.filter((b) => !DROP.has(b.name) && !FIXTURE_IDS.has(b.id))].map(settled);

/** TV → Streaming: everything you can watch now, newest season first. */
export const TV_STREAMING: BrowseItem[] = [...POOL]
  .filter((r) => cleanProviders(r.where).length > 0)
  .sort((a, b) => (b.latestSeasonAir ?? b.firstAirDate).localeCompare(a.latestSeasonAir ?? a.firstAirDate))
  .map((r) => showCard(r));

/** TV → New seasons: a season premiered in the last ~60 days or is airing now. */
export const TV_NEW_SEASONS: BrowseItem[] = POOL.filter((r) => r.latestSeasonAir && daysBetween(r.latestSeasonAir, TODAY) <= 60 && daysBetween(r.latestSeasonAir, TODAY) >= 0)
  .sort((a, b) => b.latestSeasonAir!.localeCompare(a.latestSeasonAir!))
  .map((r) => showCard(r, `S${r.seasons} · ${fmtShortDate(r.latestSeasonAir!)}`));

/** TV → Coming soon: announced next-season premieres (a few hand-picked, from TMDB next-episode data). */
export const TV_COMING_SOON: BrowseItem[] = [
  ...POOL.filter((r) => r.nextAirDate && daysBetween(TODAY, r.nextAirDate) > 7).map((r) => showCard(r, fmtShortDate(r.nextAirDate!))),
  ...POOL.filter((r) => r.status === "Returning Series" && !r.nextAirDate && r.latestSeasonAir && daysBetween(r.latestSeasonAir, TODAY) > 200)
    .slice(0, 6)
    .map((r) => showCard(r, `Season ${r.seasons + 1} · TBA`)),
];

type MovieRow = (typeof movieData.home)[number];
function movieCard(m: MovieRow, chip: string): BrowseItem {
  return {
    id: m.id,
    title: m.title,
    posterPath: m.posterPath,
    chip,
    sub: [m.releaseDate.slice(0, 4), m.genre].filter(Boolean).join(" · "),
    scores: derivedScores(m.id, m.voteAverage, m.voteCount),
    logos: cleanProviders(m.where as Provider[]).slice(0, 3),
  };
}
export const MOVIES_HOME: BrowseItem[] = movieData.home.map((m) => movieCard(m, m.releaseDate.slice(0, 4)));
export const MOVIES_THEATERS: BrowseItem[] = movieData.theaters.filter((m) => m.releaseDate >= "2026-10-20" && m.posterPath).map((m) => movieCard(m, `Opened ${fmtShortDate(m.releaseDate)}`));

export const SHOWS = showData;
export function getShow(id: number): Show | undefined {
  return showData.find((s) => s.id === id);
}
export const SHOW_IDS = showData.map((s) => s.id);
