import { audienceIsBucketed, fmtCompact, fmtCount } from "@/lib/format";
import type { ScoreView } from "@/lib/movies-query";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "./score-icons";

export type ScoreKey = "tomatometer" | "popcornmeter" | "imdb";

type ScoreMovie = { tomatometer: ScoreView; popcornmeter: ScoreView; imdb: ScoreView };

export type ScoreSpec = {
  key: ScoreKey;
  /** "94%" / "8.1" */
  text: string;
  /** Compact count under it: "516", "2.2K", "25K+" (null = unknown). */
  sub: string | null;
  /** Tooltip. */
  name: string;
  source: string;
  detail: string;
  /** Too few reviews to count in filters and sorting. */
  faded: boolean;
  value: number;
  /** 0–100 for meters. */
  pct: number;
  meterColor: string;
  fullCount: string;
};

const countTail = (n: number | null, noun: string, bucketed = false) => (n === null ? "" : ` · ${fmtCount(n, noun, bucketed)}`);

/** The three headline scores that exist for a movie, with everything needed to draw and explain them. */
export function scoreSpecs(movie: ScoreMovie): ScoreSpec[] {
  const { tomatometer: t, popcornmeter: p, imdb: i } = movie;
  const popBucketed = audienceIsBucketed(p.count);
  const out: ScoreSpec[] = [];
  if (t.value !== null)
    out.push({
      key: "tomatometer",
      text: `${t.value}%`,
      sub: t.count === null ? null : fmtCompact(t.count),
      name: "Tomatometer",
      source: `Rotten Tomatoes critics · ${t.value >= 60 ? "Fresh" : "Rotten"}`,
      detail: `${t.value}%${countTail(t.count, "review")}`,
      faded: t.faded,
      value: t.value,
      pct: t.value,
      meterColor: t.value >= 60 ? "#fa320a" : "#23c961",
      fullCount: fmtCount(t.count, "review"),
    });
  if (p.value !== null)
    out.push({
      key: "popcornmeter",
      text: `${p.value}%`,
      sub: p.count === null ? null : fmtCompact(p.count, popBucketed),
      name: "Popcornmeter",
      source: "Rotten Tomatoes audience",
      detail: `${p.value}%${countTail(p.count, "rating", popBucketed)}`,
      faded: p.faded,
      value: p.value,
      pct: p.value,
      meterColor: p.value >= 60 ? "#ffc233" : "#23c961",
      fullCount: fmtCount(p.count, "rating", popBucketed),
    });
  if (i.value !== null)
    out.push({
      key: "imdb",
      text: i.value.toFixed(1),
      sub: i.count === null ? null : fmtCompact(i.count),
      name: "IMDb rating",
      source: "IMDb users",
      detail: `${i.value.toFixed(1)}/10${countTail(i.count, "vote")}`,
      faded: i.faded,
      value: i.value,
      pct: i.value * 10,
      meterColor: "#f5c518",
      fullCount: fmtCount(i.count, "vote"),
    });
  return out;
}

const NOUN: Record<ScoreKey, string> = { tomatometer: "review", popcornmeter: "rating", imdb: "vote" };

/** The count under a hero score: "516 reviews", "25K+ ratings", "585K votes", "1 review" (null when the count is unknown). */
export function scoreCountLabel(s: Pick<ScoreSpec, "key" | "sub">): string | null {
  if (!s.sub) return null;
  return `${s.sub} ${NOUN[s.key]}${s.sub === "1" ? "" : "s"}`;
}

export function ScoreIcon({ spec, className }: { spec: Pick<ScoreSpec, "key" | "value">; className?: string }) {
  if (spec.key === "tomatometer") return <TomatoIcon fresh={spec.value >= 60} className={className} />;
  if (spec.key === "popcornmeter") return <PopcornIcon full={spec.value >= 60} className={className} />;
  return <ImdbIcon className={className} />;
}

/** Attributes the global tooltip (ScoreTips) reads. */
export function tipAttrs(s: ScoreSpec) {
  return {
    "data-tip-name": `${s.name} · ${s.text}`,
    "data-tip-source": `${s.source}${s.detail.includes("·") ? ` · ${s.detail.split(" · ")[1]}` : ""}`,
    "data-tip-note": s.faded ? "Too few to count in filters & sorting" : undefined,
  };
}

/**
 * The scores on a poster: icon + score, compact count under it. Sized by the card's width (container queries),
 * so all three always fit. Hover, focus or tap shows the full text.
 */
export function PosterScores({ movie, sortKey }: { movie: ScoreMovie; sortKey?: string }) {
  const specs = scoreSpecs(movie);
  if (!specs.length) return <span className="mx-auto py-0.5 text-xs text-fg-3">No scores yet</span>;
  return (
    <>
      {specs.map((s) => (
        <span
          key={s.key}
          tabIndex={0}
          role="img"
          aria-label={`${s.name} ${s.text}`}
          {...tipAttrs(s)}
          className={`pointer-events-auto relative z-10 flex min-w-0 cursor-default items-center gap-1 rounded-md outline-none transition-opacity @[190px]/card:gap-1.5 ${s.faded ? "opacity-55 hover:opacity-90 focus-visible:opacity-90" : ""}`}
        >
          <i data-tip-icon className="not-italic">
            <ScoreIcon spec={s} className={s.key === "imdb" ? "h-[11px] w-[22px] @[190px]/card:h-[13px] @[190px]/card:w-[26px]" : "size-[14px] @[190px]/card:size-[16px]"} />
          </i>
          <span className="flex min-w-0 flex-col gap-[3px] leading-none">
            <b
              className={`num text-[12px] font-semibold tracking-[-0.01em] @[190px]/card:text-[13px] ${sortKey === s.key ? "text-fg underline decoration-accent decoration-2 underline-offset-[3px]" : ""}`}
            >
              {s.text}
            </b>
            {s.sub && <small className="text-[10px] text-fg-3 @[190px]/card:text-[10.5px]">{s.sub}</small>}
          </span>
        </span>
      ))}
    </>
  );
}
