import Link from "next/link";
import type { ReactNode } from "react";
import { factSpans, factSpans2 } from "@/lib/detail-layout";
import { buildMovieTheme, type MovieTheme } from "@/lib/movie-theme";
import type { PosterPalette } from "@/lib/poster-color";
import { User } from "../icons";
import { PosterBox } from "./poster-box";
import { PinnedBackdrop } from "./pinned-backdrop";
import type { BackdropVariant } from "@/lib/backdrop-lab";

const IMG = "https://image.tmdb.org/t/p";

export function SectionTitle({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
      {children}
      {note && <small className="text-sm font-normal tracking-normal text-fg-3">{note}</small>}
    </h2>
  );
}

/** Grid column spans, as full class names (Tailwind only sees whole strings). */
const SPAN6 = { 2: "min-[701px]:col-span-2", 3: "min-[701px]:col-span-3", 6: "min-[701px]:col-span-6" } as const;
const SPAN2 = { 1: "col-span-1", 2: "col-span-2" } as const;

/** One fact: a hairline on top, label over value. No box, no icon. */
export function Fact({ label, children, sub, className = "" }: { label: string; children: ReactNode; sub?: string; className?: string }) {
  return (
    <div className={`min-w-0 border-t border-line-2 py-3.5 ${className}`}>
      <dt className="text-[13px] text-fg-3">{label}</dt>
      <dd className="mt-1 text-[15px] font-medium leading-snug">
        {children}
        {sub && <small className="mt-0.5 block text-[13px] font-normal text-fg-3">{sub}</small>}
      </dd>
    </div>
  );
}

export type FactItem = { key: string; label: string; value: ReactNode; sub?: string };

/** The facts grid: three to a row, a short last row stretches (see `factSpans`). `lead` is an extra full-width fact above them (TV: Seasons). */
export function FactGrid({ facts, lead }: { facts: FactItem[]; lead?: ReactNode }) {
  const spans6 = factSpans(facts.length);
  const spans2 = factSpans2(facts.length);
  if (!facts.length && !lead) return null;
  return (
    <section aria-label="Facts">
      <dl className="grid grid-cols-2 gap-x-6 min-[701px]:grid-cols-6 min-[701px]:gap-x-8">
        {lead}
        {facts.map((f, i) => (
          <Fact key={f.key} label={f.label} sub={f.sub} className={`${SPAN2[spans2[i] as 1 | 2]} ${SPAN6[spans6[i] as 2 | 3 | 6]}`}>
            {f.value}
          </Fact>
        ))}
      </dl>
    </section>
  );
}

/** Directors / writers / creators: each name opens that person's page. */
export function PeopleLinks({ people }: { people: { id: number; name: string }[] }) {
  return people.map((p, i) => (
    <span key={p.id}>
      {i > 0 && ", "}
      <Link href={`/person/${p.id}`} className="underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-white hover:decoration-accent">
        {p.name}
      </Link>
    </span>
  ));
}

export type CastMember = { id: number; name: string; character: string | null; profilePath: string | null; /** TV: episodes they appear in. */ episodes?: number | null };

/** A swipeable rail of round photos on a phone, three columns from 701px. No boxes; each opens the person's page (a subtle ring on hover). */
export function CastSection({ cast, note }: { cast: CastMember[]; note: string }) {
  if (!cast.length) return null;
  return (
    <section>
      <SectionTitle note={note}>Cast</SectionTitle>
      <ul className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 min-[701px]:mx-0 min-[701px]:grid min-[701px]:grid-cols-3 min-[701px]:gap-x-8 min-[701px]:gap-y-6 min-[701px]:overflow-visible min-[701px]:px-0 min-[701px]:pb-0">
        {cast.map((c) => (
          <li key={c.id} className="w-[76px] min-w-0 shrink-0 min-[701px]:w-auto">
            <Link href={`/person/${c.id}`} className="group/c flex flex-col text-center outline-none min-[701px]:flex-row min-[701px]:items-center min-[701px]:gap-4 min-[701px]:text-left">
              <div className="mx-auto grid size-[72px] shrink-0 place-items-center overflow-hidden rounded-full bg-s3 text-fg-3 ring-1 ring-white/10 transition-shadow group-hover/c:ring-white/35 group-focus-visible/c:ring-2 group-focus-visible/c:ring-accent-hi min-[701px]:mx-0 min-[701px]:size-16">
                {c.profilePath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`${IMG}/w185${c.profilePath}`} alt="" loading="lazy" className="size-full object-cover [object-position:center_20%]" />
                ) : (
                  <User className="size-5" />
                )}
              </div>
              <div className="min-w-0">
                <b className="mt-2 line-clamp-2 text-xs font-medium leading-tight transition-colors group-hover/c:text-white min-[701px]:mt-0 min-[701px]:line-clamp-none min-[701px]:text-[15px] min-[701px]:font-semibold">{c.name}</b>
                {(c.character || c.episodes) && (
                  <span className="mt-0.5 line-clamp-1 text-xs leading-tight text-fg-3 min-[701px]:mt-[3px] min-[701px]:line-clamp-2 min-[701px]:text-[13px] min-[701px]:leading-snug">
                    {[c.character, c.episodes ? `${c.episodes} ${c.episodes === 1 ? "episode" : "episodes"}` : null].filter(Boolean).join(" · ")}
                  </span>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The per-poster theme from a stored palette, else from the dominant color alone. The header uses its accent too. */
export const themeOf = (title: { posterPalette: PosterPalette | null; posterColor: string | null }): MovieTheme =>
  buildMovieTheme(title.posterPalette ?? (title.posterColor ? { dominant: title.posterColor, accent: title.posterColor, shadow: "#141827" } : null));

/**
 * The page stage shared by movies and TV shows: blurred poster wash, hero artwork (fixed height per breakpoint, the header floats over
 * it), the tilted poster box, the serif title + tagline, the meta line and status lines, the actions, "where to watch" (below 1180px
 * before the overview), the main column and the sidebar. `below` goes after the stage (series row, More like this).
 */
export function DetailLayout({
  theme,
  title,
  tagline,
  posterPath,
  backdropPath,
  posterColor,
  metaLine,
  status,
  actions,
  whereCompact,
  main,
  side,
  below,
  top,
  pinned = null,
}: {
  theme: MovieTheme;
  title: string;
  tagline: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  posterColor: string | null;
  /** The `<ul>` items of the meta line. */
  metaLine: ReactNode;
  /** The status lines under the meta line. */
  status: ReactNode;
  /** Score block and the buttons. */
  actions: ReactNode;
  whereCompact: ReactNode;
  main: ReactNode;
  side: ReactNode;
  below?: ReactNode;
  top?: ReactNode;
  /** Design lab only (`?backdrop=`): pin the backdrop behind the page. Null = today's look. */
  pinned?: BackdropVariant | null;
}) {
  const t = theme.solid.dominant;
  const long = title.length > 28 ? "text-[clamp(28px,3.4vw,50px)]" : title.length > 18 ? "text-[clamp(34px,4.4vw,62px)]" : "text-[clamp(36px,5.4vw,76px)]";
  return (
    <article style={{ ...theme.vars, "--tone": t } as React.CSSProperties} className="relative isolate overflow-clip">
      {top}
      {/* Page-wide wash: the poster, blurred to a mood and darkened, dissolving into the page color as you scroll down. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[min(1700px,100%)] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,rgb(0_0_0/0.6)_42%,transparent_100%)]">
        {posterPath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${IMG}/w342${posterPath}`} alt="" className="absolute inset-0 size-full scale-[1.6] object-cover opacity-90 [filter:blur(64px)_saturate(1.5)_brightness(0.55)]" />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: [
              "radial-gradient(900px 700px at 12% 14%, color-mix(in srgb, var(--dominant) 24%, transparent), transparent 70%)",
              "radial-gradient(800px 640px at 92% 36%, color-mix(in srgb, var(--accent) 15%, transparent), transparent 70%)",
              "linear-gradient(180deg, color-mix(in srgb, var(--shadow-tone) 55%, transparent), transparent 85%)",
            ].join(","),
          }}
        />
      </div>

      {pinned && <PinnedBackdrop backdropPath={backdropPath} variant={pinned} />}

      {/* Hero: fixed height per breakpoint, so the poster and title never move with the artwork's size. The header floats over it. */}
      <div className="relative z-[1] h-[360px] min-[701px]:h-[512px] min-[1180px]:h-[592px]">
        {/* Design lab `?backdrop=morph`: the fixed layer (PinnedBackdrop) draws this artwork instead, so it never scrolls. */}
        {!(pinned === "morph" && backdropPath) && (
        <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,#000_0%,#000_52%,transparent_100%)]">
          {backdropPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${IMG}/w1280${backdropPath}`} alt="" className="absolute inset-0 size-full object-cover [object-position:50%_22%]" />
          ) : (
            <div className="absolute inset-0" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--dominant) 40%, var(--shadow-tone)), var(--shadow-tone))" }} />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: [
                "linear-gradient(180deg, color-mix(in srgb, var(--shadow-tone) 50%, transparent) 0, transparent 140px)",
                "linear-gradient(90deg, color-mix(in srgb, var(--shadow-tone) 90%, transparent) 0%, color-mix(in srgb, var(--shadow-tone) 58%, transparent) 40%, color-mix(in srgb, var(--shadow-tone) 6%, transparent) 78%)",
              ].join(","),
            }}
          />
        </div>
        )}
      </div>

      <div data-stage className="wrap stage">
        <div className="st-left">
          <div className="st-poster">
            <PosterBox title={title} posterPath={posterPath} color={posterColor} />
          </div>

          <div className="st-title">
            <h1 className={`text-balance font-serif font-normal leading-[0.96] tracking-[-0.012em] [text-shadow:0_2px_24px_rgb(0_0_0/0.5)] max-[700px]:text-[34px] ${long}`}>{title}</h1>
            {tagline && <p className="mt-2.5 font-serif text-[17px] italic leading-[1.3] text-fg-2 [text-shadow:0_1px_14px_rgb(0_0_0/0.6)] min-[701px]:mt-3">{tagline}</p>}
          </div>

          <div className="st-meta">
            <div className="meta-line text-[15px] font-medium leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
              <ul>{metaLine}</ul>
            </div>
            {status}
          </div>

          <div className="st-actions">{actions}</div>

          {/* Below 1180px the sidebar column is gone: "where to watch" comes right after the buttons, before the overview. */}
          <div className="st-where min-[1180px]:hidden">{whereCompact}</div>

          <div className="st-main space-y-10">{main}</div>
        </div>

        {/* No panel: sections separated by space and hairlines. From 1180px it is the right-hand column (it stays in view on tall screens). */}
        <aside className="st-side">
          <div className="[@media(min-width:1180px)_and_(min-height:900px)]:sticky [@media(min-width:1180px)_and_(min-height:900px)]:top-6">{side}</div>
        </aside>
      </div>

      {below}
    </article>
  );
}

/** "More like this": a rail of poster cards (the caller renders each card). */
export function SimilarRail({ note, children }: { note: string; children: ReactNode }) {
  return (
    <section className="mt-12" aria-labelledby="more-like-this">
      <div className="wrap">
        <SectionTitle note={note}>
          <span id="more-like-this">More like this</span>
        </SectionTitle>
      </div>
      <ul className="rail-scroll no-scrollbar -mt-1 flex overflow-x-auto pb-4 pt-1 min-[701px]:[--rail-gap:16px]">
        <li aria-hidden className="rail-gutter" />
        {children}
        <li aria-hidden className="rail-gutter" />
      </ul>
    </section>
  );
}

export const SimilarItem = ({ children }: { children: ReactNode }) => <li className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]">{children}</li>;
