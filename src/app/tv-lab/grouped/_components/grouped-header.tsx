import Link from "next/link";
import { AccountMenu } from "@/components/account/account-menu";
import { HeaderSearch } from "@/components/search/header-search";
import { Wordmark } from "@/components/wordmark";

export type NavKey = "movies-home" | "movies-theaters" | "tv-streaming" | "tv-new" | null;
type Medium = "movies" | "tv";

const BASE = "/tv-lab/grouped";
const GROUPS: { medium: Medium; label: string; items: { key: Exclude<NavKey, null>; href: string; label: string }[] }[] = [
  {
    medium: "movies",
    label: "Movies",
    items: [
      { key: "movies-home", href: `${BASE}/movies`, label: "At Home" },
      { key: "movies-theaters", href: `${BASE}/movies/theaters`, label: "In Theaters" },
    ],
  },
  {
    medium: "tv",
    label: "TV",
    items: [
      { key: "tv-streaming", href: BASE, label: "Streaming" },
      { key: "tv-new", href: `${BASE}/new-seasons`, label: "New Seasons" },
    ],
  },
];

const mediumOf = (k: NavKey): Medium | null => (k === null ? null : k.startsWith("movies") ? "movies" : "tv");

function NavLink({ href, label, current }: { href: string; label: string; current: boolean }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`relative whitespace-nowrap py-2 transition-colors ${current ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-fg-2 hover:text-fg"}`}
    >
      {label}
    </Link>
  );
}

/** The tiny caps label that names a group. The group you are in reads a step brighter. */
const labelCls = (on: boolean) => `text-[11px] font-semibold uppercase leading-none tracking-[0.12em] ${on ? "text-fg-2" : "text-fg-3"}`;

/**
 * Header with ONE nav row, sections grouped by medium: "MOVIES At Home · In Theaters | TV Streaming · New Seasons".
 * Both media are always one click away; there is no mode. From 1100px it sits inline in the header (label beside its links);
 * below that it becomes a second row under the header with each label stacked over its links, so both groups fit in 390px.
 * `active`: the current page (a show page passes `medium` only: its group label is lit, no link is underlined).
 * `overlay`: floats over the hero artwork (show page), like the movie page.
 */
export function GroupedHeader({ active = null, medium, overlay = false, accent }: { active?: NavKey; medium?: Medium; overlay?: boolean; accent?: string }) {
  const here = medium ?? mediumOf(active);
  return (
    <header style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined} className={overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}>
      <div className="wrap flex h-[60px] items-center gap-3 min-[701px]:h-[72px] min-[1100px]:gap-9">
        <Link href={`${BASE}/movies`} aria-label="Matinee home" className="pt-0.5">
          <Wordmark className="text-[32px] min-[701px]:text-4xl" />
        </Link>

        {/* Desktop / wide tablet: inline. */}
        <nav aria-label="Primary" className="flex items-center text-[15px] font-medium max-[1099px]:hidden">
          {GROUPS.map((g, i) => (
            <div key={g.medium} className="flex items-center">
              {i > 0 && <span aria-hidden className="mx-7 h-5 w-px bg-line-3" />}
              <div className="flex items-center gap-[22px]">
                <span className={labelCls(here === g.medium)}>{g.label}</span>
                {g.items.map((n) => (
                  <NavLink key={n.key} href={n.href} label={n.label} current={active === n.key} />
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap min-[701px]:gap-2 [&>*]:ml-0!">
          <HeaderSearch phoneIcon />
          <AccountMenu name="Jason Web" email="jason@example.com" image={null} unread={0} />
        </div>
      </div>

      {/* Phone / small tablet: a second row, no scrolling at 390px; scrolls sideways below ~340px. */}
      <nav aria-label="Primary" className={`wrap no-scrollbar flex items-end overflow-x-auto pb-1 text-sm font-medium min-[1100px]:hidden ${overlay ? "[text-shadow:0_1px_10px_rgb(0_0_0/0.6)]" : ""}`}>
        {GROUPS.map((g, i) => (
          <div key={g.medium} className="flex shrink-0 flex-col gap-0.5">
            <span className={`${labelCls(here === g.medium)} ${i > 0 ? "ml-8" : ""}`}>{g.label}</span>
            <div className={`flex items-center gap-4 ${i > 0 ? "relative ml-0 pl-8" : ""}`}>
              {i > 0 && <span aria-hidden className="absolute left-[15px] top-1/2 h-5 w-px -translate-y-1/2 bg-line-3" />}
              {g.items.map((n) => (
                <NavLink key={n.key} href={n.href} label={n.label} current={active === n.key} />
              ))}
            </div>
          </div>
        ))}
      </nav>
    </header>
  );
}
