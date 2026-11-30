import { audienceIsBucketed, fmtCompact, fmtCount } from "@/lib/format";
import { imdbTitleUrl, rottenTomatoesUrl } from "@/lib/outbound-links";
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

/** "Hide ratings" is on for whoever this item was loaded for: nothing is drawn for its scores (not even "No scores yet"). */
export const scoresHidden = (movie: Partial<ScoreMovie>): boolean => movie.tomatometer?.hidden === true;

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

/** What a title's outbound score links are built from (a movie / show detail already has both). */
export type ScoreLinkSource = { rtUrl?: string | null; imdbId?: string | null };

/**
 * Where a headline score opens: the Tomatometer and the Popcornmeter → the title's Rotten Tomatoes page (`rtUrl` is the RT path from
 * MDBList, e.g. "/m/jaws"), IMDb → the title's IMDb page. Null when we don't know the page (the score is then plain text, never a guess).
 */
export function scoreHref(key: ScoreKey, src: ScoreLinkSource): string | null {
  // Both ids come from outside (MDBList / TMDB): validated and built on the expected host (lib/outbound-links.ts), else plain.
  return key === "imdb" ? imdbTitleUrl(src.imdbId) : rottenTomatoesUrl(src.rtUrl);
}

/**
 * Accessible name of a headline score on the detail page: "Rotten Tomatoes: 92% Tomatometer, 516 reviews", "IMDb: 8.3 rating, 585K votes",
 * plus "(too few reviews)" when it is dimmed and "(opens in a new tab)" when it is a link (`link`). The visible count is abbreviated
 * ("25K+"), so the label carries the full one.
 */
export function scoreLinkLabel(s: Pick<ScoreSpec, "key" | "text"> & Partial<Pick<ScoreSpec, "fullCount" | "faded">>, link = false): string {
  const name = s.key === "imdb" ? `IMDb: ${s.text} rating` : `Rotten Tomatoes: ${s.text} ${s.key === "tomatometer" ? "Tomatometer" : "Popcornmeter"}`;
  return [name, s.fullCount ? `, ${s.fullCount}` : "", s.faded ? ` (too few ${NOUN[s.key]}s)` : "", link ? " (opens in a new tab)" : ""].join("");
}

/** Attributes the global tooltip (ScoreTips) reads (poster cards). */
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
  if (scoresHidden(movie)) return null;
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
