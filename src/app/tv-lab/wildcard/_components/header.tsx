import Link from "next/link";
import { Wordmark } from "@/components/wordmark";
import { Bell, Search } from "./icons";
import { BASE } from "./media-dock";

export type Medium = "movies" | "tv";

/** Each world has its own sections. Nothing here mentions the other world: that is the dock's job. */
const NAV: Record<Medium, { key: string; href: string; label: string }[]> = {
  movies: [
    { key: "home", href: `${BASE}/movies`, label: "At Home" },
    { key: "theaters", href: `${BASE}/movies#theaters`, label: "In Theaters" },
  ],
  tv: [
    { key: "streaming", href: BASE, label: "Streaming" },
    { key: "on-air", href: `${BASE}#on-the-air`, label: "On the Air" },
  ],
};

const field =
  "h-10 w-full rounded-full border border-line-2 bg-white/[0.06] pl-10 pr-4 text-[15px] text-fg placeholder:text-fg-3 outline-none transition-[width,background-color,border-color] hover:bg-white/[0.09] focus:border-line-3 focus:bg-white/[0.1]";

/**
 * The site header, as in production (wordmark, the world's two sections, search, account), with two changes:
 * the sections are the current world's, and search is scoped to it ("Search TV"). Static: no data, no account lookup.
 */
export function Header({ medium, active = null, overlay = false, accent }: { medium: Medium; active?: string | null; overlay?: boolean; accent?: string }) {
  const home = medium === "movies" ? `${BASE}/movies` : BASE;
  return (
    <header style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined} className={overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}>
      <div className="wrap flex h-[60px] items-center gap-3 min-[420px]:gap-5 min-[701px]:h-[72px] min-[701px]:gap-9">
        <Link href={home} aria-label="Matinee home" className="pt-0.5">
          <Wordmark className="text-[32px] min-[701px]:text-4xl" />
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-[14px] whitespace-nowrap text-sm font-medium min-[420px]:gap-[18px] min-[701px]:gap-[26px] min-[701px]:text-[15px]">
          {NAV[medium].map((n) => (
            <Link
              key={n.key}
              href={n.href}
              aria-current={active === n.key ? "page" : undefined}
              className={`relative py-2 transition-colors ${active === n.key ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-fg-2 hover:text-fg"}`}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap min-[701px]:gap-2">
          <div role="search" className="relative w-[190px] transition-[width] duration-200 focus-within:w-[320px] max-[700px]:hidden">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2" />
            <input type="search" aria-label={medium === "tv" ? "Search TV shows" : "Search movies and people"} placeholder={medium === "tv" ? "Search TV" : "Search movies"} className={`${field} [&::-webkit-search-cancel-button]:hidden`} />
          </div>
          <button type="button" aria-label="Search" className="grid size-9 place-items-center rounded-full text-fg-2 transition-colors hover:bg-white/10 hover:text-fg min-[701px]:hidden">
            <Search className="size-5 text-current" />
          </button>
          {/* Notifications are about movies only (no TV notifications yet), so the bell belongs to the movie world. */}
          {medium === "movies" && (
            <button type="button" aria-label="Notifications" className="relative grid size-9 place-items-center rounded-full text-fg-2 transition-colors hover:bg-white/10 hover:text-fg max-[700px]:hidden">
              <Bell className="size-[19px]" />
            </button>
          )}
          <span aria-label="Account" className="grid size-9 shrink-0 place-items-center rounded-full bg-[hsl(214_40%_62%)] text-sm font-semibold text-black/80 ring-1 ring-white/15">
            JW
          </span>
        </div>
      </div>
    </header>
  );
}
