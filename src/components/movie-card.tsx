import Link from "next/link";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "./score-icons";
import type { MovieItem } from "@/lib/movies-query";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDate(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

/** "Nov 20" (adds the year only if it isn't this year). */
function fmtShort(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}${y !== new Date().getFullYear() ? `, ${y}` : ""}`;
}

export function fmtRuntime(min: number | null) {
  if (!min) return null;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}

const nf = new Intl.NumberFormat("en-US");
/**
 * Full count with its noun: "44 reviews", "585,220 votes".
 * `bucketed`: the number is a lower bound (RT's audience count comes in buckets from 50 up), so it gets a "+".
 */
export function fmtCount(n: number | null, noun: string, bucketed = false) {
  if (n === null) return "";
  return `${nf.format(n)}${bucketed ? "+" : ""} ${noun}${n === 1 ? "" : "s"}`;
}

/** Short count for tight spots: exact under 1,000 ("44", "516"), then "2.2K", "28K", "608K", "1.2M". */
export function fmtCompact(n: number, bucketed = false) {
  const plus = bucketed ? "+" : "";
  if (n < 1000) return `${n}${plus}`;
  const [div, unit] = n < 1_000_000 ? [1000, "K"] : [1_000_000, "M"];
  const v = n / div;
  return `${v < 10 ? Math.floor(v * 10) / 10 : Math.floor(v)}${unit}${plus}`;
}

/** RT reports audience counts as buckets (50, 100, 250, … 25,000) once there are 50+. */
export const audienceIsBucketed = (n: number | null) => n !== null && n >= 50;

/**
 * One score on the poster: icon + number, with a small tooltip (above the score row) on hover / focus / tap.
 * Faded when there are too few reviews for it to count in filters and sorting.
 */
function ScorePill({
  icon,
  text,
  sub,
  name,
  source,
  detail,
  faded,
}: {
  icon: React.ReactNode;
  text: string;
  /** Second line: compact count ("516", "25K+", "608K"). */
  sub: string | null;
  name: string;
  source: string;
  detail: string;
  faded: boolean;
}) {
  return (
    <span tabIndex={0} className="group/score flex shrink-0 cursor-default items-center gap-1 outline-none">
      <span className={`flex items-center gap-1 ${faded ? "opacity-50" : ""}`}>
        {icon}
        <span className="flex flex-col leading-none">
          <span className="font-mono text-[12px] font-semibold tabular-nums tracking-tight text-white">{text}</span>
          {sub && <span className="mt-0.5 font-mono text-[9.5px] tabular-nums tracking-tight text-white/60">{sub}</span>}
        </span>
      </span>
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full left-0 z-10 mb-2 w-max max-w-full rounded-md border border-line bg-ink/95 px-2.5 py-1.5 text-left opacity-0 shadow-xl backdrop-blur transition-opacity duration-150 group-hover/score:opacity-100 group-focus/score:opacity-100`}
      >
        <span className="block text-[11px] font-semibold text-cream">{name}</span>
        <span className="block text-[10px] text-dim">{source}</span>
        <span className="mt-1 block font-mono text-[11px] text-cream">{detail}</span>
        {faded && <span className="mt-1 block text-[10px] leading-snug text-amber">Too few to count in filters &amp; sorting</span>}
      </span>
    </span>
  );
}

function Scores({ movie }: { movie: MovieItem }) {
  const { tomatometer: t, popcornmeter: p, imdb: i } = movie;
  const count = (n: number | null, noun: string, bucketed = false) => (n === null ? "" : ` · ${fmtCount(n, noun, bucketed)}`);
  const short = (n: number | null, bucketed = false) => (n === null ? null : fmtCompact(n, bucketed));
  const popBucketed = audienceIsBucketed(p.count);
  const pills = [
    t.value !== null && {
      key: "rt",
      icon: <TomatoIcon fresh={t.value >= 60} className="size-4" />,
      text: `${t.value}%`,
      sub: short(t.count),
      name: "Tomatometer",
      source: `Rotten Tomatoes critics · ${t.value >= 60 ? "Fresh" : "Rotten"}`,
      detail: `${t.value}%${count(t.count, "review")}`,
      faded: t.faded,
    },
    p.value !== null && {
      key: "pop",
      icon: <PopcornIcon full={p.value >= 60} className="size-4" />,
      text: `${p.value}%`,
      sub: short(p.count, popBucketed),
      name: "Popcornmeter",
      source: "Rotten Tomatoes audience",
      detail: `${p.value}%${count(p.count, "rating", popBucketed)}`,
      faded: p.faded,
    },
    i.value !== null && {
      key: "imdb",
      icon: <ImdbIcon className="h-3.5" />,
      text: i.value.toFixed(1),
      sub: short(i.count),
      name: "IMDb rating",
      source: "IMDb users",
      detail: `${i.value.toFixed(1)}/10${count(i.count, "vote")}`,
      faded: i.faded,
    },
  ].filter((x) => !!x);
  return (
    // Tooltips are positioned against this row (always fits inside the poster).
    <div className="relative z-10 flex flex-wrap items-center gap-x-2 gap-y-1.5">
      {pills.map(({ key, ...pill }) => (
        <ScorePill key={key} {...pill} />
      ))}
    </div>
  );
}

/** Services that look identical on a poster (same brand logo): show only the first one. */
const SAME_BRAND: Record<string, string> = {
  "amazon-video": "prime-video",
  "apple-tv-store": "apple-tv",
};

/** Every service it's on (stream/free/rent/buy merged, same-brand logos merged), in display order. */
function uniqueServices(movie: MovieItem) {
  const seen = new Set<string>();
  return movie.where
    .flatMap((g) => g.services)
    .filter((s) => {
      const brand = SAME_BRAND[s.key] ?? s.key;
      if (seen.has(brand)) return false;
      seen.add(brand);
      return true;
    });
}

function hue(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function ServiceChip({ name, logoPath }: { name: string; logoPath: string | null }) {
  if (logoPath) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`https://image.tmdb.org/t/p/w92${logoPath}`}
        alt={name}
        title={name}
        loading="lazy"
        className="size-6 rounded-md object-cover shadow-md ring-1 ring-black/40"
      />
    );
  }
  const initials = name
    .split(/[\s+]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span
      title={name}
      aria-label={name}
      className="grid size-6 place-items-center rounded-md font-mono text-[9px] font-semibold text-ink shadow-md ring-1 ring-black/40"
      style={{ background: `hsl(${hue(name)} 45% 68%)` }}
    >
      {initials}
    </span>
  );
}

export function Poster({ movie }: { movie: Pick<MovieItem, "title" | "posterPath"> }) {
  if (movie.posterPath) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`https://image.tmdb.org/t/p/w342${movie.posterPath}`}
        alt={`${movie.title} poster`}
        loading="lazy"
        className="size-full object-cover"
      />
    );
  }
  const h = hue(movie.title);
  return (
    <div
      className="flex size-full flex-col justify-between p-4"
      style={{
        background: `linear-gradient(160deg, hsl(${h} 35% 22%), hsl(${(h + 40) % 360} 40% 10%))`,
      }}
    >
      <span className="font-mono text-[9px] uppercase tracking-[0.25em] text-cream/40">No poster</span>
      <span className="font-display text-7xl leading-none text-cream/25">{movie.title.replace(/^(the|a|an) /i, "")[0]}</span>
    </div>
  );
}

const MAX_LOGOS = 4;

export function MovieCard({ movie }: { movie: MovieItem }) {
  const runtime = fmtRuntime(movie.runtime);
  const svcs = uniqueServices(movie);
  const extra = svcs.length - MAX_LOGOS;
  return (
    <article className="rise group relative">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg border border-line bg-raised transition-colors group-hover:border-amber/60">
        <div className="size-full transition-transform duration-500 group-hover:scale-[1.03]">
          <Poster movie={movie} />
        </div>

        {/* where to watch: top right */}
        {svcs.length > 0 && (
          <div
            // z-10: above the card's stretched link, so each logo opens its service (new tab) instead of the movie page.
            className="absolute right-1.5 top-1.5 z-10 flex flex-col items-end gap-1"
            title={svcs.map((s) => s.name).join(", ")}
          >
            {svcs.slice(0, extra > 0 ? MAX_LOGOS - 1 : MAX_LOGOS).map((s) => (
              <a
                key={s.key}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Watch on ${s.name}`}
                title={`Watch on ${s.name}`}
                className="rounded-md outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-amber"
              >
                <ServiceChip name={s.name} logoPath={s.logoPath} />
              </a>
            ))}
            {extra > 0 && (
              <span className="grid size-6 place-items-center rounded-md bg-ink/85 font-mono text-[9px] font-semibold text-cream ring-1 ring-black/40">
                +{extra + 1}
              </span>
            )}
          </div>
        )}

        {/* scores + home date: bottom, on a fade */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-2 pb-2 pt-10">
          <Scores movie={movie} />
        </div>
      </div>

      <div className="px-0.5 pt-2">
        <h2 className="truncate font-display text-[15px] leading-snug" title={movie.title}>
          {/* Stretched link: the whole card opens the movie page; score tooltips sit above it. */}
          <Link href={`/movie/${movie.tmdbId}`} className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-amber">
            {movie.title}
          </Link>
        </h2>
        <p className="mt-0.5 truncate text-[11px] text-dim">
          <span title={`At home ${fmtDate(movie.homeReleaseDate)} · In theaters ${fmtDate(movie.usTheatricalDate)}`}>
            Home {fmtShort(movie.homeReleaseDate)}
          </span>
          {runtime && <span> · {runtime}</span>}
        </p>
      </div>
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div>
      <div className="skeleton aspect-[2/3] rounded-lg" />
      <div className="space-y-1.5 pt-2">
        <div className="skeleton h-4 w-3/4 rounded" />
        <div className="skeleton h-3 w-1/2 rounded" />
      </div>
    </div>
  );
}
