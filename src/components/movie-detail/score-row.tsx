import type { MovieDetail } from "@/lib/movies-query";
import { ScoreIcon, scoreCountLabel, scoreHref, scoreLinkLabel, scoreSpecs, scoresHidden, type ScoreLinkSource } from "../scores";

/**
 * The headline scores: glyph + number, with the review count right under the number ("516 reviews"). Each score is the link to its
 * source (Tomatometer and Popcornmeter → the title's Rotten Tomatoes page, IMDb → its IMDb page; a new tab), named for screen readers
 * ("Rotten Tomatoes: 94% Tomatometer, 516 reviews (opens in a new tab)"); where we don't know the page the score is plain. No tooltip: the number, the count and the
 * label say it. Dimmed only when the score has too few reviews to count.
 */
export function ScoreRow({ movie }: { movie: Pick<MovieDetail, "tomatometer" | "popcornmeter" | "imdb"> & ScoreLinkSource }) {
  // "Hide ratings": nothing at all, not even "No scores yet".
  if (scoresHidden(movie)) return null;
  const specs = scoreSpecs(movie);
  if (!specs.length) return <p className="text-sm text-fg-2 [text-shadow:0_1px_10px_rgb(0_0_0/0.7)]">No scores yet</p>;
  return (
    <ul className="grid grid-cols-3 items-start gap-x-2 min-[701px]:flex min-[701px]:flex-wrap min-[701px]:gap-x-10 min-[701px]:gap-y-4">
      {specs.map((s) => {
        const count = scoreCountLabel(s);
        const href = scoreHref(s.key, movie);
        const label = scoreLinkLabel(s, !!href);
        const cls = `flex items-start gap-2.5 rounded-lg max-[380px]:gap-1.5 ${s.faded ? "opacity-60" : ""}`;
        const body = (
          <>
            <span className="mt-0.5 [filter:drop-shadow(0_1px_6px_rgb(0_0_0/0.65))]">
              <ScoreIcon spec={s} className={s.key === "imdb" ? "h-[18px] w-9" : "size-5"} />
            </span>
            <span className="flex flex-col gap-1.5">
              <span className="num text-[24px] font-semibold max-[380px]:text-[22px] leading-none tracking-[-0.02em] [text-shadow:0_1px_3px_rgb(0_0_0/0.6),0_2px_18px_rgb(0_0_0/0.65)]">{s.text}</span>
              {count && <span className="whitespace-nowrap text-[13px] leading-none max-[380px]:text-xs text-fg-3 [text-shadow:0_1px_8px_rgb(0_0_0/0.7)]">{count}</span>}
            </span>
          </>
        );
        return (
          <li key={s.key}>
            {href ? (
              // The padding / negative margin pair gives the hover wash and the focus ring room without moving anything.
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                className={`${cls} -mx-2 -my-1.5 px-2 py-1.5 outline-none transition-[background-color,opacity] hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-accent-hi ${s.faded ? "hover:opacity-90 focus-visible:opacity-90" : ""}`}
              >
                {body}
              </a>
            ) : (
              <div role="img" aria-label={label} className={cls}>
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
