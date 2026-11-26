/** Navigation model for the tabs direction: two modes (primary), each with its own sections (secondary). */
export type Mode = "movies" | "tv";

export const ROOT = "/tv-lab/tabs";

export const MODES: { key: Mode; label: string; href: string }[] = [
  { key: "movies", label: "Movies", href: `${ROOT}/movies` },
  { key: "tv", label: "TV", href: ROOT },
];

export type Section = { key: string; label: string; href: string; blurb: string };

export const SECTIONS: Record<Mode, Section[]> = {
  movies: [
    { key: "home", label: "At home", href: `${ROOT}/movies`, blurb: "New movies you can watch tonight, with real scores." },
    { key: "theaters", label: "In theaters", href: `${ROOT}/movies/theaters`, blurb: "What’s playing in US theaters now, with real scores. No showtimes." },
  ],
  tv: [
    { key: "streaming", label: "Streaming", href: ROOT, blurb: "Shows you can watch tonight, newest seasons first, with real scores." },
    { key: "new", label: "New seasons", href: `${ROOT}/new-seasons`, blurb: "Seasons that premiered in the last two months, or are airing now." },
    { key: "soon", label: "Upcoming", href: `${ROOT}/coming-soon`, blurb: "Announced premieres and returning seasons. Dates only when they’re official." },
  ],
};
