/** Person page logic (pure): credits → one filmography list, ages and dates. */
import { fmtDate } from "./format";
import type { LibraryMedia } from "./library";

/** One credit from TMDB: a movie (`title`, `release_date`) or, in `combined_credits`, a TV show (`name`, `first_air_date`, `episode_count`). */
export type RawMovieCredit = {
  id?: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  /** TV: how many episodes the credit covers. */
  episode_count?: number;
  poster_path?: string | null;
  adult?: boolean;
  video?: boolean;
  popularity?: number;
  vote_count?: number;
  genre_ids?: number[];
  /** Billing position of a cast credit (0 = top billed). */
  order?: number;
  character?: string;
  job?: string;
  department?: string;
};

export const ROLES = ["Acting", "Directing", "Writing", "Producing"] as const;
export type Role = (typeof ROLES)[number];

export type FilmographyEntry = {
  id: number;
  /** Movie and TV ids are separate TMDB id spaces: an entry is (media, id). */
  media: "movie" | "tv";
  title: string;
  /** "YYYY-MM-DD" or null (unreleased and undated). */
  releaseDate: string | null;
  year: string | null;
  posterPath: string | null;
  popularity: number;
  /** TMDB's all-time vote count: the steadier "how notable" signal (popularity is today's buzz). */
  voteCount: number;
  /** Characters played, in the order TMDB lists them. */
  characters: string[];
  /** "Director", "Writer", "Producer" (screenplay, story and novel credits fold into Writer; executive producers into Producer). */
  jobs: string[];
  /** Which filmography chips it belongs to. */
  roles: Role[];
  /** Best (lowest) billing position among the acting credits; null without one. */
  billing: number | null;
  /** Only a "Self" / archive-footage / making-of appearance: hidden by default. */
  appearance: boolean;
  /** TV: episodes the credit covers (cast credits add up, crew credits take the largest); null for movies and when TMDB doesn't say. */
  episodes: number | null;
  /** TV: hosts the show themselves ("Self - Host" over many episodes): a real credit, but ranked low. */
  host: boolean;
};

const CREW_JOBS: Record<string, string> = {
  Creator: "Creator",
  Director: "Director",
  Writer: "Writer",
  Screenplay: "Writer",
  Story: "Writer",
  Novel: "Writer",
  "Original Story": "Writer",
  "Short Story": "Writer",
  "Co-Writer": "Writer",
  Teleplay: "Writer",
};
const JOB_ROLE: Record<string, Role> = { Creator: "Writing", Director: "Directing", Writer: "Writing", Producer: "Producing" };
const JOB_ORDER = ["Creator", "Director", "Writer", "Producer"];
const DOCUMENTARY = 99;
/** TMDB genres of shows where a person mostly plays themselves: Talk, News, Reality. */
const SELF_GENRES = [10767, 10763, 10764];
/** A TV credit with fewer episodes than this is a guest spot: in the filmography, never in Known for or Watch tonight. */
export const MIN_TV_EPISODES = 3;
/** A talk / news / reality credit counts as a real role only from this many episodes (sketch casts, panel regulars with a character). */
const SELF_SHOW_EPISODES = 10;

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** The display job for a crew credit ("Executive Producer" → "Producer"), or null when it isn't one we list. */
function crewJob(job: string | undefined): string | null {
  if (!job) return null;
  if (CREW_JOBS[job]) return CREW_JOBS[job];
  return /producer/i.test(job) ? "Producer" : null;
}

/**
 * A character line that isn't a role but the person appearing as themselves: "Self", "Himself - Guest", "Self (archive footage)",
 * "Herself". A narrator stays ("Self - Narrator", "Narrator"): that is a real job. "(uncredited)" roles stay too.
 */
export function isAppearanceCharacter(character: string): boolean {
  const c = character.trim();
  if (!c) return false;
  if (/narrat/i.test(c)) return false;
  return /\barchive (footage|material|photos?)\b/i.test(c) || /^(self|himself|herself|themselves|themself)\b/i.test(c) || /\b(as )?(himself|herself|themselves)\b/i.test(c);
}

/** "The Making of X", behind-the-scenes extras and featurettes: documentaries about a film rather than a film. */
export function isMakingOf(title: string): boolean {
  return /\b(the making of|making of|making-of|behind the scenes|behind-the-scenes|featurette|on the set of|a look at|inside the making)\b/i.test(title);
}

/**
 * Acting credits plus directing / writing / producing credits as one list of movies: a movie appears once (even with several
 * roles or several crew jobs), adult titles and "video" extras are dropped, newest first with undated movies last.
 */
export function buildFilmography(cast: RawMovieCredit[] | undefined, crew: RawMovieCredit[] | undefined): FilmographyEntry[] {
  type Draft = FilmographyEntry & { doc: boolean; selfShow: boolean; castEpisodes: Map<string, number>; crewEpisodes: number };
  const byId = new Map<string, Draft>();
  const entry = (c: RawMovieCredit): Draft | null => {
    const media = c.media_type === "tv" ? "tv" : "movie";
    const title = media === "tv" ? c.name : c.title;
    if (!Number.isInteger(c.id) || !title || c.adult || c.video) return null;
    const key = `${media}:${c.id}`;
    let e = byId.get(key);
    if (!e) {
      const date = media === "tv" ? c.first_air_date : c.release_date;
      const releaseDate = isDate(date) ? date : null;
      e = {
        id: c.id!,
        media,
        title,
        releaseDate,
        year: releaseDate?.slice(0, 4) ?? null,
        posterPath: c.poster_path ?? null,
        popularity: c.popularity ?? 0,
        voteCount: c.vote_count ?? 0,
        characters: [],
        jobs: [],
        roles: [],
        billing: null,
        appearance: false,
        episodes: null,
        host: false,
        doc: !!c.genre_ids?.includes(DOCUMENTARY),
        selfShow: !!c.genre_ids?.some((g) => SELF_GENRES.includes(g)),
        castEpisodes: new Map(),
        crewEpisodes: 0,
      };
      byId.set(key, e);
    }
    return e;
  };
  const acted = new Set<string>();
  const keyOf = (e: { media: string; id: number }) => `${e.media}:${e.id}`;
  for (const c of cast ?? []) {
    const e = entry(c);
    if (!e) continue;
    acted.add(keyOf(e));
    const ch = c.character?.trim();
    if (ch && !e.characters.includes(ch)) e.characters.push(ch);
    // Episodes add up over different characters of one show (Conan: "Self", "Self - Guest": different episodes); the same
    // character listed twice is one credit, so its largest count stands.
    if (typeof c.episode_count === "number") e.castEpisodes.set(ch ?? "", Math.max(e.castEpisodes.get(ch ?? "") ?? 0, c.episode_count));
    if (typeof c.order === "number" && (e.billing === null || c.order < e.billing)) e.billing = c.order;
  }
  for (const c of crew ?? []) {
    const job = crewJob(c.job);
    if (!job) continue;
    const e = entry(c);
    if (!e) continue;
    if (!e.jobs.includes(job)) e.jobs.push(job);
    if (typeof c.episode_count === "number") e.crewEpisodes = Math.max(e.crewEpisodes, c.episode_count);
  }
  return [...byId.values()]
    .map(({ doc, selfShow, castEpisodes, crewEpisodes, ...e }) => {
      const jobs = [...e.jobs].sort((a, b) => JOB_ORDER.indexOf(a) - JOB_ORDER.indexOf(b));
      const acting = acted.has(keyOf(e));
      // Documentaries list the person "Self - Director / Writer": when they have the crew credit, that line only repeats it.
      const characters = jobs.length ? e.characters.filter((c) => !/^self\b/i.test(c)) : e.characters;
      const roles = ROLES.filter((r) => (r === "Acting" ? acting : jobs.some((j) => JOB_ROLE[j] === r)));
      const tv = e.media === "tv";
      const episodes = tv ? Math.max([...castEpisodes.values()].reduce((a, b) => a + b, 0), crewEpisodes) || null : null;
      const host = tv && acting && (episodes ?? 0) >= SELF_SHOW_EPISODES && e.characters.some((c) => /\bhost\b/i.test(c));
      let appearance: boolean;
      if (!tv) {
        // Only an appearance when acting is all they did there and every line says "Self" / archive footage
        // (or it is a documentary / making-of with no character at all).
        appearance = acting && !jobs.length && (e.characters.length ? e.characters.every(isAppearanceCharacter) : doc || isMakingOf(e.title));
      } else if (!acting || jobs.length || host) {
        appearance = false;
      } else if (e.characters.length && e.characters.every(isAppearanceCharacter)) {
        appearance = true; // playing themselves
      } else if (!e.characters.length) {
        appearance = selfShow || doc; // no role at all in a talk / news / reality / documentary show
      } else {
        appearance = selfShow && (episodes ?? 0) < SELF_SHOW_EPISODES; // a bit in a talk show; a long-running sketch cast stays
      }
      return { ...e, jobs, characters, roles, appearance, episodes, host };
    })
    .sort(compareEntries);
}

/** Newest release first; undated last (most popular first among them); same date: most popular, then title. */
export function compareEntries(a: FilmographyEntry, b: FilmographyEntry): number {
  if (a.releaseDate !== b.releaseDate) {
    if (!a.releaseDate) return 1;
    if (!b.releaseDate) return -1;
    return a.releaseDate < b.releaseDate ? 1 : -1;
  }
  return b.popularity - a.popularity || a.title.localeCompare(b.title) || (a.media === b.media ? 0 : a.media === "movie" ? -1 : 1) || a.id - b.id;
}

/** "19 episodes" / "1 episode". */
export const episodesText = (n: number) => `${n} ${n === 1 ? "episode" : "episodes"}`;

/** The line under a filmography title: "Cooper · Director, Writer", "Director", "Mal (voice)"; a show adds its episodes: "Mark Scout · 19 episodes". */
export function roleText(e: Pick<FilmographyEntry, "characters" | "jobs"> & { media?: "movie" | "tv"; episodes?: number | null }): string {
  const chars = e.characters.slice(0, 2).join(" / ");
  const jobs = e.jobs.join(", ");
  const eps = e.media === "tv" && e.episodes ? episodesText(e.episodes) : "";
  return [chars, jobs, eps].filter(Boolean).join(" · ");
}

/** Whole years between two "YYYY-MM-DD" dates. */
export function ageBetween(birth: string, on: string): number | null {
  if (!isDate(birth) || !isDate(on)) return null;
  const [by, bm, bd] = birth.split("-").map(Number);
  const [y, m, d] = on.split("-").map(Number);
  const age = y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
  return age >= 0 && age < 150 ? age : null;
}

/** "Jul 30, 1970 · age 56" or "Jul 30, 1970 – Jan 5, 2020 · aged 49". null when TMDB has no birthday. */
export function lifeText(birthday: string | null | undefined, deathday: string | null | undefined, today: string): string | null {
  if (!isDate(birthday)) return null;
  if (isDate(deathday)) {
    const age = ageBetween(birthday, deathday);
    return `${fmtDate(birthday)} – ${fmtDate(deathday)}${age === null ? "" : ` · aged ${age}`}`;
  }
  const age = ageBetween(birthday, today);
  return `${fmtDate(birthday)}${age === null ? "" : ` · age ${age}`}`;
}

/** The biography split into paragraphs (TMDB separates them with blank lines); empty when there is none. */
export function bioParagraphs(bio: string | null | undefined): string[] {
  return (bio ?? "").replace(/\r\n?/g, "\n").split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean);
}

// ── Known for, role chips, the filterable filmography ─────────────────────────────────────────────────────────────

/** True for the departments whose credits the filmography lists (so its list is the person's full credit list). */
export const tracksDepartment = (department: string | null | undefined) => !!department && Object.hasOwn(DEPARTMENT_ROLE, department);

const DEPARTMENT_ROLE: Record<string, Role> = { Acting: "Acting", Directing: "Directing", Writing: "Writing", Production: "Producing" };

/** Chips to show: a role the person has (non-appearance) credits in, with the count; Acting also shows when it only has appearances. */
export function roleCounts(entries: Pick<FilmographyEntry, "roles" | "appearance">[]): { role: Role; count: number }[] {
  return ROLES.map((role) => ({ role, count: entries.filter((e) => !e.appearance && e.roles.includes(role)).length })).filter(
    (r) => r.count > 0 || (r.role === "Acting" && entries.some((e) => e.appearance)),
  );
}

/** The chip selected first: the person's TMDB department when they have credits in it, else the role with the most credits. */
export function defaultRole(department: string | null | undefined, counts: { role: Role; count: number }[]): Role | null {
  const wanted = tracksDepartment(department) ? DEPARTMENT_ROLE[department!] : undefined;
  if (wanted && counts.some((c) => c.role === wanted && c.count > 0)) return wanted;
  const best = [...counts].sort((a, b) => b.count - a.count)[0];
  return best?.count ? best.role : (counts[0]?.role ?? null);
}

export const KNOWN_FOR_COUNT = 8;
const MIN_BILLED = 12;
/** TV vote counts run several times lower than movies' for the same fame (Severance 3k vs Interstellar 42k): this evens them out when the two are ranked together. */
export const TV_VOTE_WEIGHT = 2.5;

/** A TV credit that is a real part of someone's work: not an appearance, and either a creator credit or at least a few episodes. */
export const isMeaningfulTv = (e: Pick<FilmographyEntry, "media" | "appearance" | "episodes" | "jobs">): boolean =>
  e.media === "tv" && !e.appearance && (e.jobs.includes("Creator") || (e.episodes ?? 0) >= MIN_TV_EPISODES);

/** How much of a show the person is: a series regular (20+ episodes) counts in full, a handful of episodes about half, a host a third of that. */
export function tvProminence(e: Pick<FilmographyEntry, "episodes" | "host">): number {
  const n = e.episodes ?? 0;
  const base = n >= 20 || n === 0 ? 1 : n >= 10 ? 0.9 : n >= 5 ? 0.7 : 0.5;
  return e.host ? base * 0.3 : base;
}

/** "How notable here", movies and shows on one scale: a movie's votes; a show's votes × TV_VOTE_WEIGHT × how much of it they are. */
export const rankWeight = (e: Pick<FilmographyEntry, "media" | "voteCount" | "episodes" | "host">): number =>
  e.media === "tv" ? e.voteCount * TV_VOTE_WEIGHT * tvProminence(e) : e.voteCount;

/**
 * "Known for": the most notable movies and shows in the person's main field (`rankWeight`: all-time TMDB votes, shows scaled and
 * weighted by their share of it; popularity breaks ties). Actors: top-billed movies first (a cameo in a huge movie isn't what they're
 * known for), unless there are too few of those; shows need at least a few episodes (guest spots stay out) and talk / news / reality
 * appearances never count. Unreleased titles, appearances and posterless titles are skipped.
 */
export function pickKnownFor(entries: FilmographyEntry[], department: string | null | undefined, today: string, limit = KNOWN_FOR_COUNT): FilmographyEntry[] {
  const role = defaultRole(department, roleCounts(entries));
  if (!role) return [];
  const pool = entries.filter((e) => e.roles.includes(role) && !e.appearance && e.posterPath && e.releaseDate !== null && e.releaseDate <= today && e.voteCount > 0 && (e.media === "movie" || isMeaningfulTv(e)));
  const movies = pool.filter((e) => e.media === "movie");
  const shows = pool.filter((e) => e.media === "tv");
  const billed = role === "Acting" ? movies.filter((e) => e.billing !== null && e.billing < MIN_BILLED) : movies;
  const from = billed.length + shows.length >= limit ? [...billed, ...shows] : pool;
  return [...from].sort((a, b) => rankWeight(b) - rankWeight(a) || b.voteCount - a.voteCount || b.popularity - a.popularity || (a.media === b.media ? 0 : a.media === "movie" ? -1 : 1) || a.id - b.id).slice(0, limit);
}

/** One filmography row as sent to the browser (short keys: the whole list ships as JSON). */
export type FilmRow = {
  id: number;
  title: string;
  /** Release date, or "" when undated. */
  date: string;
  poster: string | null;
  /** Bit i set = belongs to ROLES[i]. */
  roles: number;
  /** 1 when it is only an appearance. */
  app?: 1;
  /** 1 for a TV show (its id is a TV id, linked to /tv/<id>). */
  tv?: 1;
  /** Sort weight: a movie's TMDB votes; a show's votes scaled onto the same range (`TV_VOTE_WEIGHT`). */
  votes: number;
  /** TV: "2022–present" / "2005–2013" when our database knows the show (otherwise the row shows the first-air year). */
  years?: string;
  /** "Cooper · Director" */
  line?: string;
  /** Tomatometer % and IMDb rating, when our database has a score that counts. */
  rt?: number;
  imdb?: number;
};

export type RowScores = { rt?: number; imdb?: number };
/** What our database adds to a TV row: its run ("2022–present") and scores. */
export type TvRowInfo = { years: string | null; scores: RowScores };

/** Most rows we ever send: the credits beyond it are appearances and the least-voted ones nobody scrolls to. */
export const MAX_ROWS = 400;
const LINE_MAX = 90;
const TITLE_MAX = 120;

const roleMask = (roles: Role[]) => roles.reduce((m, r) => m | (1 << ROLES.indexOf(r)), 0);
export const hasRole = (mask: number, role: Role) => (mask & (1 << ROLES.indexOf(role))) !== 0;

/** Compact rows for the client list. Over `max`, appearances go first, then the least-voted credits. */
export function toRows(entries: FilmographyEntry[], scores: Map<number, RowScores> = new Map(), max = MAX_ROWS, shows: Map<number, TvRowInfo> = new Map()): FilmRow[] {
  const weight = (e: FilmographyEntry) => (e.media === "tv" ? e.voteCount * TV_VOTE_WEIGHT : e.voteCount);
  const keep = entries.length > max ? [...entries].sort((a, b) => Number(a.appearance) - Number(b.appearance) || weight(b) - weight(a) || b.popularity - a.popularity || a.id - b.id).slice(0, max) : entries;
  return keep.map((e) => {
    const line = roleText(e);
    const tv = e.media === "tv";
    const info = tv ? shows.get(e.id) : undefined;
    const s = tv ? info?.scores : scores.get(e.id);
    const row: FilmRow = { id: e.id, title: e.title.slice(0, TITLE_MAX), date: e.releaseDate ?? "", poster: e.posterPath, roles: roleMask(e.roles), votes: Math.round(weight(e)) };
    if (tv) row.tv = 1;
    if (info?.years) row.years = info.years;
    if (e.appearance) row.app = 1;
    if (line) row.line = line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line;
    if (s?.rt !== undefined) row.rt = s.rt;
    if (s?.imdb !== undefined) row.imdb = s.imdb;
    return row;
  });
}

export type FilmSort = "newest" | "popular";

/** All · Movies · TV, as the Library's switch (`?type=movies|tv` here; anything else is All). */
export function parsePersonMedia(v: string | string[] | undefined): LibraryMedia {
  const t = Array.isArray(v) ? v[0] : v;
  return t === "tv" ? "tv" : t === "movies" || t === "movie" ? "movie" : "all";
}
const inMedia = (r: Pick<FilmRow, "tv">, media: LibraryMedia = "all") => media === "all" || (media === "tv") === !!r.tv;

/** The role chips for the rows of one media filter (same rule as `roleCounts`). */
export function rowRoleCounts(rows: Pick<FilmRow, "roles" | "app" | "tv">[], media: LibraryMedia = "all"): { role: Role; count: number }[] {
  const list = rows.filter((r) => inMedia(r, media));
  return ROLES.map((role) => ({ role, count: list.filter((r) => !r.app && hasRole(r.roles, role)).length })).filter((r) => r.count > 0 || (r.role === "Acting" && list.some((x) => x.app)));
}

/** Not out yet: a future date, or none. */
export const isUpcoming = (date: string, today: string) => date === "" || date > today;

/**
 * What the list shows for a chip + sort. Appearances only when asked for (and only ever in Acting).
 * Newest: unreleased movies first as "upcoming" (soonest first, undated last), then the released ones newest first.
 * Most popular: one list by TMDB votes.
 */
export function selectRows(rows: FilmRow[], o: { role: Role; sort: FilmSort; appearances: boolean; today: string; media?: LibraryMedia }): { upcoming: FilmRow[]; released: FilmRow[]; appearances: number } {
  const inRole = rows.filter((r) => hasRole(r.roles, o.role) && inMedia(r, o.media));
  const appearances = inRole.filter((r) => r.app).length;
  const shown = inRole.filter((r) => o.appearances || !r.app);
  if (o.sort === "popular") return { upcoming: [], released: [...shown].sort((a, b) => b.votes - a.votes || a.title.localeCompare(b.title) || a.id - b.id), appearances };
  const upcoming = shown.filter((r) => isUpcoming(r.date, o.today)).sort((a, b) => (a.date === "" ? 1 : b.date === "" ? -1 : a.date < b.date ? -1 : a.date > b.date ? 1 : b.votes - a.votes));
  const released = shown.filter((r) => !isUpcoming(r.date, o.today)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.votes - a.votes || a.title.localeCompare(b.title) || a.id - b.id));
  return { upcoming, released, appearances };
}

/** The scores a row shows: Tomatometer and IMDb, each only when its review count reaches the viewer's minimum (same rule as the cards). */
export function rowScore(
  r: { rtCritic: number | null; rtCriticCount: number | null; imdbRating: number | null; imdbVotes: number | null },
  t: { minCritics: number; minVotes: number; hideRatings?: boolean },
): RowScores {
  const out: RowScores = {};
  // "Hide ratings": a filmography row shows no score at all.
  if (t.hideRatings) return out;
  if (r.rtCritic !== null && (r.rtCriticCount ?? 0) >= t.minCritics) out.rt = r.rtCritic;
  if (r.imdbRating !== null && r.imdbRating > 0 && (r.imdbVotes ?? 0) >= t.minVotes) out.imdb = Math.round(r.imdbRating * 10) / 10;
  return out;
}
