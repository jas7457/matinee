import Link from "next/link";
import { Poster } from "@/components/poster";
import { PosterScores } from "@/components/scores";
import { ServiceLogo } from "@/components/service-logo";
import { ChevronDown } from "@/components/icons";
import type { ScoreView } from "@/lib/movies-query";

/** Same grid as the movie lists: 2 columns on a phone … 6 from 1440px. */
export const GRID = "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-[30px] lg:grid-cols-4 xl:grid-cols-5 3xl:grid-cols-6";

export type CardData = {
  title: string;
  posterPath: string | null;
  /** Poster chip (top left): a season + date for TV ("S6 · Dec 8"), the home date for movies. */
  chip: string;
  sub: string;
  scores: { tomatometer: ScoreView; popcornmeter: ScoreView; imdb: ScoreView };
  services: { key: string; name: string; logoPath: string | null }[];
  href: string | null;
  tone?: string | null;
  /** The chip is an announced future date (accent fill, like the site's "Out today" / watchlist chips). */
  chipHighlight?: boolean;
  /** Rail cards (More like this) have no scores / services. */
  bare?: boolean;
};

/** The site's poster card (MovieCard) as a static, DB-free copy: poster, chip, score strip, title, sub-line, service logos. */
export function PosterCard({ c, priority = false }: { c: CardData; priority?: boolean }) {
  return (
    <article className="poster-card rise group/card @container/card relative min-w-0" style={{ "--tone": c.tone ?? undefined } as React.CSSProperties}>
      <div className="poster-frame relative aspect-[2/3] overflow-hidden rounded-xl bg-s2">
        <div className="size-full transition-transform duration-500 ease-out-soft group-hover/card:scale-[1.035]">
          <Poster title={c.title} posterPath={c.posterPath} priority={priority} />
        </div>
        <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />
        {c.chip && <span className={`pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-lg border py-[5px] pl-2 pr-2.5 text-xs font-semibold leading-none ${c.chipHighlight ? "border-transparent bg-accent text-on-accent" : "border-line-2 bg-bg/85 text-fg"}`}>
          <i aria-hidden className={`size-1.5 rounded-full ${c.chipHighlight ? "bg-on-accent" : "bg-[var(--tone,#8f9bb3)]"}`} />
          {c.chip}
        </span>}
        {!c.bare && (
        <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center justify-start gap-x-3.5 rounded-[10px] has-[>:nth-child(3)]:justify-between has-[>:nth-child(3)]:gap-x-1 border border-line-2 bg-bg/90 px-2 py-[7px] @[190px]/card:px-2.5">
          <PosterScores movie={c.scores} />
        </div>
        )}
      </div>
      <div className="px-0.5 pt-2.5">
        <h3 className="truncate text-sm font-semibold leading-tight tracking-[-0.005em] transition-colors duration-200 group-hover/card:text-[color-mix(in_srgb,var(--tone)_45%,white)]" title={c.title}>
          {c.href ? (
            <Link href={c.href} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
              {c.title}
            </Link>
          ) : (
            c.title
          )}
        </h3>
        <p className="mt-1 truncate text-xs text-fg-3">{c.sub}</p>
        {!c.bare && (
          <div className="relative mt-2 flex items-center gap-1">
            {c.services.map((s) => (
              <ServiceLogo key={s.key} name={s.name} logoPath={s.logoPath} />
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function Pill({ children, active = false }: { children: string; active?: boolean }) {
  return (
    <button
      type="button"
      className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150 ${active ? "bg-fg text-bg hover:bg-fg-2" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
    >
      {children}
      <ChevronDown className={`size-3 ${active ? "opacity-70" : "text-fg-3"}`} />
    </button>
  );
}

/** The site's sticky pill filter bar (static: the pills don't open anything in this mock). */
export function FilterBar({ pills, count, noun, sort }: { pills: string[]; count: number; noun: string; sort: string }) {
  return (
    <div className="sticky top-0 z-40 border-b border-line bg-[rgb(9_13_32/0.72)] backdrop-blur-[20px] backdrop-saturate-[1.8]">
      <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
        <div role="toolbar" aria-label="Filters" className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto max-[700px]:flex-1 max-[700px]:pr-7 max-[700px]:[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]">
          {pills.map((p) => (
            <Pill key={p}>{p}</Pill>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap text-sm text-fg-3">
          <span className="hidden min-[901px]:inline">
            <b className="num font-semibold text-fg-2">{count}</b> {noun}
          </span>
          <Pill>{sort}</Pill>
        </div>
      </div>
    </div>
  );
}

/** "Now / Coming soon" next to the movie page title (static copy of the site's switch). */
export function NowSoon() {
  return (
    <div role="radiogroup" aria-label="View" className="inline-flex rounded-xl border border-line bg-bg p-[3px] shadow-[inset_0_1px_3px_rgb(0_0_0/0.45)]">
      {["Now", "Coming soon"].map((l, i) => (
        <button key={l} type="button" role="radio" aria-checked={i === 0} className={`h-[30px] whitespace-nowrap rounded-[9px] px-3.5 text-[13px] font-medium ${i === 0 ? "bg-s3 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.55),0_0_0_1px_var(--line-2)]" : "text-fg-2"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function GridHeading({ children, count, noun }: { children: string; count: number; noun: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
      {children}
      <small className="text-sm font-normal tracking-normal text-fg-3">
        <b className="num font-medium text-fg-2">{count}</b> {noun}
      </small>
    </h2>
  );
}
