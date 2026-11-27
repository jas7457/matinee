import type { MovieDetail } from "@/lib/movies-query";
import { ScoreIcon, scoreCountLabel, scoreSpecs, tipAttrs } from "../scores";

/**
 * The headline scores: glyph + number, with the review count right under the number ("516 reviews"). The name and source
 * stay in the same hover / focus / tap tooltip as the poster cards. Dimmed only when the score has too few reviews to count.
 */
export function ScoreRow({ movie }: { movie: Pick<MovieDetail, "tomatometer" | "popcornmeter" | "imdb"> }) {
  const specs = scoreSpecs(movie);
  if (!specs.length) return <p className="text-sm text-fg-2 [text-shadow:0_1px_10px_rgb(0_0_0/0.7)]">No scores yet</p>;
  return (
    <ul className="grid grid-cols-3 items-start gap-x-2 min-[701px]:flex min-[701px]:flex-wrap min-[701px]:gap-x-10 min-[701px]:gap-y-4">
      {specs.map((s) => {
        const count = scoreCountLabel(s);
        return (
          <li
            key={s.key}
            tabIndex={0}
            role="img"
            aria-label={`${s.name} ${s.text}`}
            {...tipAttrs(s)}
            className={`flex cursor-default items-start gap-2.5 rounded-lg max-[380px]:gap-1.5 outline-none ${s.faded ? "opacity-60" : ""}`}
          >
            <span data-tip-icon className="mt-0.5 [filter:drop-shadow(0_1px_6px_rgb(0_0_0/0.65))]">
              <ScoreIcon spec={s} className={s.key === "imdb" ? "h-[18px] w-9" : "size-5"} />
            </span>
            <span className="flex flex-col gap-1.5">
              <span className="num text-[24px] font-semibold max-[380px]:text-[22px] leading-none tracking-[-0.02em] [text-shadow:0_1px_3px_rgb(0_0_0/0.6),0_2px_18px_rgb(0_0_0/0.65)]">{s.text}</span>
              {count && <span className="whitespace-nowrap text-[13px] leading-none max-[380px]:text-xs text-fg-3 [text-shadow:0_1px_8px_rgb(0_0_0/0.7)]">{count}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
