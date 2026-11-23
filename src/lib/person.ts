/** Person page logic (pure): credits → one filmography list, ages and dates. */
import { fmtDate } from "./format";

export type RawMovieCredit = {
  id?: number;
  title?: string;
  release_date?: string;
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
};

const CREW_JOBS: Record<string, string> = {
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
const JOB_ROLE: Record<string, Role> = { Director: "Directing", Writer: "Writing", Producer: "Producing" };
const JOB_ORDER = ["Director", "Writer", "Producer"];
const DOCUMENTARY = 99;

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
  type Draft = FilmographyEntry & { doc: boolean };
  const byId = new Map<number, Draft>();
  const entry = (c: RawMovieCredit): Draft | null => {
    if (!Number.isInteger(c.id) || !c.title || c.adult || c.video) return null;
    let e = byId.get(c.id!);
    if (!e) {
      const releaseDate = isDate(c.release_date) ? c.release_date : null;
      e = {
        id: c.id!,
        title: c.title,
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
        doc: !!c.genre_ids?.includes(DOCUMENTARY),
      };
      byId.set(c.id!, e);
    }
    return e;
  };
  const acted = new Set<number>();
  for (const c of cast ?? []) {
    const e = entry(c);
    if (!e) continue;
    acted.add(e.id);
    const ch = c.character?.trim();
    if (ch && !e.characters.includes(ch)) e.characters.push(ch);
    if (typeof c.order === "number" && (e.billing === null || c.order < e.billing)) e.billing = c.order;
  }
  for (const c of crew ?? []) {
    const job = crewJob(c.job);
    if (!job) continue;
    const e = entry(c);
    if (e && !e.jobs.includes(job)) e.jobs.push(job);
  }
  return [...byId.values()]
    .map(({ doc, ...e }) => {
      const jobs = [...e.jobs].sort((a, b) => JOB_ORDER.indexOf(a) - JOB_ORDER.indexOf(b));
      const acting = acted.has(e.id);
      // Documentaries list the person "Self - Director / Writer": when they have the crew credit, that line only repeats it.
      const characters = jobs.length ? e.characters.filter((c) => !/^self\b/i.test(c)) : e.characters;
      const roles = ROLES.filter((r) => (r === "Acting" ? acting : jobs.some((j) => JOB_ROLE[j] === r)));
      // Only an appearance when acting is all they did there and every line says "Self" / archive footage
      // (or it is a documentary / making-of with no character at all).
      const appearance = acting && !jobs.length && (e.characters.length ? e.characters.every(isAppearanceCharacter) : doc || isMakingOf(e.title));
      return { ...e, jobs, characters, roles, appearance };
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
  return b.popularity - a.popularity || a.title.localeCompare(b.title) || a.id - b.id;
}

/** The line under a filmography title: "Cooper · Director, Writer", "Director", "Mal (voice)". */
export function roleText(e: Pick<FilmographyEntry, "characters" | "jobs">): string {
  const chars = e.characters.slice(0, 2).join(" / ");
  const jobs = e.jobs.join(", ");
  return [chars, jobs].filter(Boolean).join(" · ");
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

/**
 * "Known for": the most notable movies in the person's main field, by all-time TMDB votes (popularity breaks ties).
 * Actors: top-billed credits first (a cameo in a huge movie isn't what they're known for), unless there are too few of those.
 * Unreleased titles, appearances and posterless titles are skipped.
 */
export function pickKnownFor(entries: FilmographyEntry[], department: string | null | undefined, today: string, limit = KNOWN_FOR_COUNT): FilmographyEntry[] {
  const role = defaultRole(department, roleCounts(entries));
  if (!role) return [];
  const pool = entries.filter((e) => e.roles.includes(role) && !e.appearance && e.posterPath && e.releaseDate !== null && e.releaseDate <= today && e.voteCount > 0);
  const billed = role === "Acting" ? pool.filter((e) => e.billing !== null && e.billing < MIN_BILLED) : pool;
  const from = billed.length >= limit ? billed : pool;
  return [...from].sort((a, b) => b.voteCount - a.voteCount || b.popularity - a.popularity || a.id - b.id).slice(0, limit);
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
  votes: number;
  /** "Cooper · Director" */
  line?: string;
  /** Tomatometer % and IMDb rating, when our database has a score that counts. */
  rt?: number;
  imdb?: number;
};

export type RowScores = { rt?: number; imdb?: number };

/** Most rows we ever send: the credits beyond it are appearances and the least-voted ones nobody scrolls to. */
export const MAX_ROWS = 400;
const LINE_MAX = 90;
const TITLE_MAX = 120;

const roleMask = (roles: Role[]) => roles.reduce((m, r) => m | (1 << ROLES.indexOf(r)), 0);
export const hasRole = (mask: number, role: Role) => (mask & (1 << ROLES.indexOf(role))) !== 0;

/** Compact rows for the client list. Over `max`, appearances go first, then the least-voted credits. */
export function toRows(entries: FilmographyEntry[], scores: Map<number, RowScores> = new Map(), max = MAX_ROWS): FilmRow[] {
  const keep = entries.length > max ? [...entries].sort((a, b) => Number(a.appearance) - Number(b.appearance) || b.voteCount - a.voteCount || b.popularity - a.popularity || a.id - b.id).slice(0, max) : entries;
  return keep.map((e) => {
    const line = roleText(e);
    const s = scores.get(e.id);
    const row: FilmRow = { id: e.id, title: e.title.slice(0, TITLE_MAX), date: e.releaseDate ?? "", poster: e.posterPath, roles: roleMask(e.roles), votes: e.voteCount };
    if (e.appearance) row.app = 1;
    if (line) row.line = line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line;
    if (s?.rt !== undefined) row.rt = s.rt;
    if (s?.imdb !== undefined) row.imdb = s.imdb;
    return row;
  });
}

export type FilmSort = "newest" | "popular";

/** Not out yet: a future date, or none. */
export const isUpcoming = (date: string, today: string) => date === "" || date > today;

/**
 * What the list shows for a chip + sort. Appearances only when asked for (and only ever in Acting).
 * Newest: unreleased movies first as "upcoming" (soonest first, undated last), then the released ones newest first.
 * Most popular: one list by TMDB votes.
 */
export function selectRows(rows: FilmRow[], o: { role: Role; sort: FilmSort; appearances: boolean; today: string }): { upcoming: FilmRow[]; released: FilmRow[]; appearances: number } {
  const inRole = rows.filter((r) => hasRole(r.roles, o.role));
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
  t: { minCritics: number; minVotes: number },
): RowScores {
  const out: RowScores = {};
  if (r.rtCritic !== null && (r.rtCriticCount ?? 0) >= t.minCritics) out.rt = r.rtCritic;
  if (r.imdbRating !== null && r.imdbRating > 0 && (r.imdbVotes ?? 0) >= t.minVotes) out.imdb = Math.round(r.imdbRating * 10) / 10;
  return out;
}
