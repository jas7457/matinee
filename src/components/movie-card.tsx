import type { MovieItem, ScoreView, WhereGroup } from "@/lib/movies-query";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtDate(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

function fmtRuntime(min: number | null) {
  if (!min) return null;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}

const nf = new Intl.NumberFormat("en-US");
function fmtCount(n: number | null, noun: string) {
  if (n === null) return "";
  return `${nf.format(n)} ${noun}${n === 1 ? "" : "s"}`;
}

function Score({
  label,
  score,
  noun,
  format = (v) => `${v}%`,
}: {
  label: string;
  score: ScoreView;
  noun: string;
  format?: (v: number) => string;
}) {
  const has = score.value !== null;
  return (
    <div
      className={score.faded ? "opacity-45" : undefined}
      title={score.faded ? "Too few reviews to count: treated as no score in filters and sorting" : undefined}
    >
      <div className="font-mono text-[8px] uppercase tracking-wide text-dim sm:text-[9px] sm:tracking-[0.14em]">{label}</div>
      <div className={`font-display text-lg leading-tight sm:text-xl ${has ? "text-cream" : "text-dim"}`}>
        {has ? format(score.value!) : "—"}
      </div>
      <div className="min-h-3.5 text-[10px] leading-tight text-dim">{has ? fmtCount(score.count, noun) : ""}</div>
    </div>
  );
}

const GROUP_LABEL: Record<WhereGroup["type"], string> = {
  stream: "Stream",
  free: "Free",
  rent: "Rent",
  buy: "Buy",
};

function hue(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function ServiceChip({ name, logoPath }: { name: string; logoPath: string | null }) {
  if (logoPath) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`https://image.tmdb.org/t/p/w92${logoPath}`}
        alt={name}
        title={name}
        loading="lazy"
        className="size-6 rounded-md object-cover"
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
      className="grid size-6 place-items-center rounded-md font-mono text-[9px] font-semibold text-ink"
      style={{ background: `hsl(${hue(name)} 45% 68%)` }}
    >
      {initials}
    </span>
  );
}

function Poster({ movie }: { movie: MovieItem }) {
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

export function MovieCard({ movie }: { movie: MovieItem }) {
  const runtime = fmtRuntime(movie.runtime);
  return (
    <article className="rise group flex flex-col overflow-hidden rounded-xl border border-line bg-surface transition-colors hover:border-amber/50">
      <div className="relative aspect-[2/3] overflow-hidden bg-raised">
        <div className="size-full transition-transform duration-500 group-hover:scale-[1.03]">
          <Poster movie={movie} />
        </div>
        <span className="absolute left-2 top-2 rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber backdrop-blur">
          Home {fmtDate(movie.homeReleaseDate)}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-3.5">
        <div>
          <h2 className="font-display text-lg leading-snug">{movie.title}</h2>
          <p className="mt-1 text-xs text-dim">
            <span title="US theatrical release">Theaters {fmtDate(movie.usTheatricalDate)}</span>
            {runtime && <span> · {runtime}</span>}
          </p>
          {movie.genres.length > 0 && <p className="mt-1 text-xs text-dim/80">{movie.genres.join(" · ")}</p>}
        </div>

        <div className="grid grid-cols-3 gap-1.5 border-y border-dashed border-line py-2.5">
          <Score label="Tomato" score={movie.tomatometer} noun="review" />
          <Score label="Popcorn" score={movie.popcornmeter} noun="rating" />
          <Score label="IMDb" score={movie.imdb} noun="vote" format={(v) => v.toFixed(1)} />
        </div>

        <div className="mt-auto space-y-1.5">
          {movie.where.length === 0 && <p className="text-xs text-dim">No services listed</p>}
          {movie.where.map((g) => (
            <div key={g.type} className="flex items-start gap-2">
              <span className="w-11 shrink-0 pt-1 font-mono text-[9px] uppercase tracking-wider text-dim">
                {GROUP_LABEL[g.type]}
              </span>
              <div className="flex flex-wrap gap-1">
                {g.services.map((s) => (
                  <ServiceChip key={s.key} name={s.name} logoPath={s.logoPath} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="skeleton aspect-[2/3]" />
      <div className="space-y-2 p-3.5">
        <div className="skeleton h-5 w-3/4 rounded" />
        <div className="skeleton h-3 w-1/2 rounded" />
        <div className="skeleton h-12 w-full rounded" />
      </div>
    </div>
  );
}
