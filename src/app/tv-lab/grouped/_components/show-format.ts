import { fmtDate, fmtShort } from "@/lib/format";
import { AS_OF, type Show } from "../_data/shows";

/** "2022–2026", "2024–present", "2022" (a one-year run). */
export function yearsLabel(show: Pick<Show, "years">): string {
  const { start, end } = show.years;
  if (end === null) return `${start}–present`;
  return end === start ? start : `${start}–${end}`;
}

export const STATUS_LABEL: Record<Show["status"], string> = {
  "Returning Series": "Returning series",
  Ended: "Ended",
  Canceled: "Canceled",
  "In Production": "In production",
};

export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** The one line about timing under the status: the next season / episode when announced, else the latest season. */
export function seasonLine(show: Show, today = AS_OF): { text: string; upcoming: boolean } | null {
  const { next, latestSeason: last } = show;
  if (next && next.airDate >= today) {
    const when = fmtShort(next.airDate, today);
    return next.episode <= 1 ? { text: `Season ${next.season} premieres ${when}`, upcoming: true } : { text: `New episode ${when}`, upcoming: true };
  }
  if (show.nextSeasonNumber) return { text: `Season ${show.nextSeasonNumber} in production`, upcoming: true };
  if (last) return { text: `${show.status === "Ended" || show.status === "Canceled" ? "Final season" : "Latest season"} ${fmtDate(last.airDate)}`, upcoming: false };
  return null;
}
