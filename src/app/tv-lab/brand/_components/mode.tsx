/** The two worlds. The mode is a property of the brand: it names the wordmark, picks the nav, and shifts the accent. */
export type Mode = "movies" | "tv";

export const BASE = "/tv-lab/brand";

export const MODES: Record<
  Mode,
  {
    /** The pill next to the wordmark. */
    short: string;
    /** The name in the switcher menu. */
    name: string;
    blurb: string;
    home: string;
    nav: { key: string; label: string; href: string }[];
    search: string;
  }
> = {
  movies: {
    short: "Movies",
    name: "Movies",
    blurb: "New releases to watch at home or in theaters",
    home: `${BASE}/movies`,
    nav: [
      { key: "home", label: "At Home", href: `${BASE}/movies` },
      { key: "theaters", label: "In Theaters", href: `${BASE}/movies#theaters` },
    ],
    search: "Search movies",
  },
  tv: {
    short: "TV",
    name: "TV shows",
    blurb: "Series you can stream tonight, with real scores",
    home: BASE,
    nav: [
      { key: "streaming", label: "Streaming", href: BASE },
      { key: "soon", label: "Coming soon", href: `${BASE}#soon` },
    ],
    search: "Search TV",
  },
};

/**
 * Movies keep the site's coral. TV takes the palette's own secondary, the mint (`--accent-2`), as its accent: the wordmark dot, the
 * active underline, selection and the one filled button all follow, and the soft glow at the top of the page swaps its two colors.
 * Rendered as a `:root` override so the body background (which paints the glow) follows too. Poster-themed show pages still
 * override --accent inside the article, exactly like movie pages do.
 */
export function ModeTheme({ mode }: { mode: Mode }) {
  if (mode === "movies") return null;
  return (
    <style>{`:root{--accent:#3fe0c5;--accent-hi:#8af0de;--on-accent:#04231d;--glow-1:rgb(63 224 197 / 0.13);--glow-2:rgb(255 77 125 / 0.08)}`}</style>
  );
}
