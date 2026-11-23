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
  character?: string;
  job?: string;
  department?: string;
};

export type FilmographyEntry = {
  id: number;
  title: string;
  /** "YYYY-MM-DD" or null (unreleased and undated). */
  releaseDate: string | null;
  year: string | null;
  posterPath: string | null;
  popularity: number;
  /** Characters played, in the order TMDB lists them. */
  characters: string[];
  /** "Director", "Writer" (screenplay, story and novel credits fold into it). */
  jobs: string[];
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
const JOB_ORDER = ["Director", "Writer"];

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

/**
 * Acting credits plus directing / writing credits as one list of movies: a movie appears once (even with several roles or
 * several crew jobs), adult titles and "video" extras are dropped, newest first with undated movies last.
 */
export function buildFilmography(cast: RawMovieCredit[] | undefined, crew: RawMovieCredit[] | undefined): FilmographyEntry[] {
  const byId = new Map<number, FilmographyEntry>();
  const entry = (c: RawMovieCredit): FilmographyEntry | null => {
    if (!Number.isInteger(c.id) || !c.title || c.adult || c.video) return null;
    let e = byId.get(c.id!);
    if (!e) {
      const releaseDate = isDate(c.release_date) ? c.release_date : null;
      e = { id: c.id!, title: c.title, releaseDate, year: releaseDate?.slice(0, 4) ?? null, posterPath: c.poster_path ?? null, popularity: c.popularity ?? 0, characters: [], jobs: [] };
      byId.set(c.id!, e);
    }
    return e;
  };
  for (const c of cast ?? []) {
    const e = entry(c);
    const ch = c.character?.trim();
    if (e && ch && !e.characters.includes(ch)) e.characters.push(ch);
  }
  for (const c of crew ?? []) {
    const job = c.job ? CREW_JOBS[c.job] : undefined;
    if (!job) continue;
    const e = entry(c);
    if (e && !e.jobs.includes(job)) e.jobs.push(job);
  }
  return [...byId.values()]
    .map((e) => ({
      ...e,
      jobs: [...e.jobs].sort((a, b) => JOB_ORDER.indexOf(a) - JOB_ORDER.indexOf(b)),
      // Documentaries list the person "Self - Director / Writer": when they have the crew credit, that line only repeats it.
      characters: e.jobs.length ? e.characters.filter((c) => !/^self\b/i.test(c)) : e.characters,
    }))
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
