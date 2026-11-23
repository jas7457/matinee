import type { MovieDetail } from "@/lib/movies-query";
import { ScoreIcon, scoreSpecs, tipAttrs, type ScoreKey } from "../scores";

const SLOTS: { key: ScoreKey; name: string }[] = [
  { key: "tomatometer", name: "Tomatometer" },
  { key: "popcornmeter", name: "Popcornmeter" },
  { key: "imdb", name: "IMDb" },
];

const ICON = (key: ScoreKey) => (key === "imdb" ? "h-[14px] w-7 @[720px]/strip:h-[18px] @[720px]/strip:w-9" : "size-6 @[720px]/strip:size-[26px]");
const CELL = "relative flex min-w-0 flex-col items-start gap-1.5 px-3.5 pb-[17px] pt-3 outline-none @[720px]/strip:flex-row @[720px]/strip:items-center @[720px]/strip:gap-3 @[720px]/strip:px-4";

/**
 * The three headline scores as one slim strip: icon, score, name + count, and a thin meter along the bottom.
 * Wide enough → each cell is a row; narrower → icon and score stack over the name and count.
 */
export function ScoreStrip({ movie }: { movie: Pick<MovieDetail, "tomatometer" | "popcornmeter" | "imdb"> }) {
  const specs = new Map(scoreSpecs(movie).map((s) => [s.key, s]));
  return (
    <div className="@container/strip">
      <div className="grid grid-cols-3 divide-x divide-line overflow-hidden rounded-2xl border border-line-2 bg-s1/85 shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_14px_30px_-18px_rgb(0_0_0/0.9)]">
        {SLOTS.map(({ key, name }) => {
          const s = specs.get(key);
          if (!s) {
            return (
              <div key={key} className={`${CELL} opacity-60`}>
                <span className="flex items-center gap-2.5 @[720px]/strip:contents">
                  <ScoreIcon spec={{ key, value: 0 }} className={ICON(key)} />
                  <span className="font-serif text-[28px] leading-none text-fg-3">–</span>
                </span>
                <span className="min-w-0 leading-tight">
                  <b className="block truncate text-[13px] font-semibold">{name}</b>
                  <small className="block text-xs text-fg-3">No score yet</small>
                </span>
              </div>
            );
          }
          return (
            <div key={key} tabIndex={s.faded ? 0 : undefined} {...(s.faded ? tipAttrs(s) : {})} className={`${CELL} ${s.faded ? "opacity-65" : ""}`}>
              <span className="flex items-center gap-2.5 @[720px]/strip:contents">
                <span data-tip-icon className="contents">
                  <ScoreIcon spec={s} className={ICON(key)} />
                </span>
                <span className="font-serif text-[30px] leading-none tracking-[-0.01em] @[720px]/strip:text-[34px]">{s.text}</span>
              </span>
              <span className="min-w-0 leading-tight">
                <b className="block truncate text-[13px] font-semibold">{name}</b>
                <small className="block truncate text-xs text-fg-3">{s.fullCount || "no count"}</small>
              </span>
              <span aria-hidden className="absolute inset-x-3.5 bottom-2 h-[3px] overflow-hidden rounded-full bg-s3 @[720px]/strip:inset-x-4">
                <i className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, s.pct))}%`, background: s.meterColor }} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
