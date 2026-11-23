import type { MovieDetail } from "@/lib/movies-query";
import { ScoreIcon, scoreSpecs, tipAttrs } from "../scores";

/**
 * The headline scores, bare: icon + number in one row, straight on the artwork. Names, sources and review counts live in
 * the same hover / focus / tap tooltip as the poster cards. Dimmed only when the score has too few reviews to count.
 */
export function ScoreRow({ movie }: { movie: Pick<MovieDetail, "tomatometer" | "popcornmeter" | "imdb"> }) {
  const specs = scoreSpecs(movie);
  if (!specs.length) return <p className="text-sm text-fg-2 [text-shadow:0_1px_10px_rgb(0_0_0/0.7)]">No scores yet</p>;
  return (
    <ul className="flex flex-wrap items-center gap-x-7 gap-y-3 min-[701px]:gap-x-9">
      {specs.map((s) => (
        <li
          key={s.key}
          tabIndex={0}
          role="img"
          aria-label={`${s.name} ${s.text}`}
          {...tipAttrs(s)}
          className={`flex cursor-default items-center gap-2.5 rounded-lg outline-none ${s.faded ? "opacity-60" : ""}`}
        >
          <span data-tip-icon className="[filter:drop-shadow(0_1px_6px_rgb(0_0_0/0.65))]">
            <ScoreIcon spec={s} className={s.key === "imdb" ? "h-[18px] w-9 min-[701px]:h-[22px] min-[701px]:w-11" : "size-7 min-[701px]:size-8"} />
          </span>
          <span className="font-serif text-[32px] leading-none tracking-[-0.01em] [text-shadow:0_1px_3px_rgb(0_0_0/0.6),0_2px_18px_rgb(0_0_0/0.65)] min-[701px]:text-[38px]">{s.text}</span>
        </li>
      ))}
    </ul>
  );
}
