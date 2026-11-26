import Link from "next/link";
import { AccountMenu } from "@/components/account/account-menu";
import { HeaderSearch } from "@/components/search/header-search";
import { Wordmark } from "@/components/wordmark";

export type Mode = "movies" | "tv";

const BASE = "/tv-lab/toggle";

/** The section links of each mode. Movies: At Home · In Theaters (as today). TV: Streaming · New seasons · Coming soon. */
export const SECTIONS = {
  movies: [
    { key: "home", label: "At Home", title: "At home", href: `${BASE}/movies`, blurb: "New movies you can watch tonight, with real scores." },
    { key: "theaters", label: "In Theaters", title: "In theaters", href: `${BASE}/movies?s=theaters`, blurb: "What’s playing in US theaters now, with real scores. No showtimes." },
  ],
  tv: [
    { key: "streaming", label: "Streaming", title: "Streaming", href: BASE, blurb: "Shows you can watch tonight, with real scores." },
    { key: "new", label: "New Seasons", title: "New seasons", href: `${BASE}?s=new`, blurb: "Returning shows with a season out now or premiering soon." },
    { key: "soon", label: "Coming Soon", title: "Coming soon", href: `${BASE}?s=soon`, blurb: "Announced premieres, with trailers and early scores." },
  ],
} as const;

export type SectionKey = (typeof SECTIONS)[Mode][number]["key"];

/**
 * Direction A: a compact two-option switch next to the wordmark. It is a pair of real links (the whole site changes),
 * styled like the site's Now / Coming soon segmented control. `overlay` = floating over a hero image (frosted, not solid).
 */
export function ModeSwitch({ mode, overlay = false }: { mode: Mode; overlay?: boolean }) {
  const opts = [
    { key: "movies", label: "Movies", href: `${BASE}/movies` },
    { key: "tv", label: "TV", href: BASE },
  ] as const;
  return (
    <nav
      aria-label="Movies or TV"
      className={`inline-flex shrink-0 rounded-xl border p-[3px] ${overlay ? "border-white/15 bg-black/30 backdrop-blur-md" : "border-line bg-bg shadow-[inset_0_1px_3px_rgb(0_0_0/0.45)]"}`}
    >
      {opts.map((o) => (
        <Link
          key={o.key}
          href={o.href}
          aria-current={mode === o.key ? "page" : undefined}
          className={`inline-flex h-[28px] items-center rounded-[9px] px-3 text-[13px] font-medium transition-colors min-[701px]:h-[30px] min-[701px]:px-3.5 ${mode === o.key ? "bg-s3 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.55),0_0_0_1px_var(--line-2)]" : "text-fg-2 hover:text-fg"}`}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}

/** Desktop: the current mode's section links, in the header. Hidden on a phone (they live in the page title there). */
function HeaderLinks({ mode, active }: { mode: Mode; active: SectionKey | null }) {
  return (
    <nav aria-label="Sections" className="flex items-center gap-[26px] whitespace-nowrap text-[15px] font-medium max-[700px]:hidden">
      {SECTIONS[mode].map((n) => (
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
  );
}

/** The site header with the Movies | TV switch. Same chrome as `SiteHeader` (search, bell, avatar), signed in as a made-up user. */
export function LabHeader({ mode, active, overlay = false, accent }: { mode: Mode; active: SectionKey | null; overlay?: boolean; accent?: string }) {
  return (
    <header style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined} className={overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}>
      <div className="wrap flex h-[60px] items-center gap-2.5 min-[701px]:h-[72px] min-[701px]:gap-5">
        <Link href={mode === "tv" ? BASE : `${BASE}/movies`} aria-label="Matinee home" className="pt-0.5">
          <Wordmark className="text-[28px] min-[420px]:text-[32px] min-[701px]:text-4xl" dot="size-[6.5px] min-[701px]:size-[7.5px]" />
        </Link>
        <ModeSwitch mode={mode} overlay={overlay} />
        <div className="min-[701px]:ml-4">
          <HeaderLinks mode={mode} active={active} />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-0.5 whitespace-nowrap min-[701px]:gap-2 [&>*]:ml-0!">
          <HeaderSearch phoneIcon />
          <AccountMenu name="Jason W" email="jason@example.com" image={null} unread={2} />
        </div>
      </div>
    </header>
  );
}

/**
 * The title area. Desktop: the page title and a one-line description (the section links are in the header). Phone: the header
 * has no room for them, so the section names ARE the title: a row of large labels, the current one bright and underlined.
 */
export function SectionHead({ mode, active, children }: { mode: Mode; active: SectionKey; children?: React.ReactNode }) {
  const list = SECTIONS[mode];
  const cur = list.find((s) => s.key === active) ?? list[0];
  return (
    <div className="wrap pb-5 pt-1.5 max-[700px]:pb-3 max-[700px]:pt-0">
      <nav aria-label="Sections" className={`no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 min-[701px]:hidden ${list.length > 2 ? "justify-between" : "gap-6"}`}>
        {list.map((s) => (
          <Link
            key={s.key}
            href={s.href}
            aria-current={s.key === active ? "page" : undefined}
            className={`relative shrink-0 py-1.5 text-[17px] font-semibold leading-[1.1] tracking-[-0.015em] transition-colors ${s.key === active ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-fg-3 hover:text-fg"}`}
          >
            {s.title}
          </Link>
        ))}
      </nav>
      <div className={`flex flex-wrap items-center gap-x-5 gap-y-2.5 ${children ? "max-[700px]:mt-3" : ""}`}>
        <h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] max-[700px]:sr-only">{cur.title}</h1>
        {children}
      </div>
      <p className="mt-2.5 max-w-[60ch] text-[15px] leading-snug text-fg-3 max-[700px]:mt-3 max-[700px]:text-sm">{cur.blurb}</p>
    </div>
  );
}
