/** The show page's hero status line ("Streaming on Hulu, Disney+"), pure and tested. The run line under it is `showRunLine` (show-format.ts). */
import { REFERENCE_COUNTRY, countryShort, type CountryCode } from "./countries";
import { fmtDate } from "./format";
import type { ShowSoon } from "./show-format";

export type ShowStatusKind = "streaming" | "rentbuy" | "soon" | "none";

/**
 * `streamNames`: services that stream or give it free (subscription / free); `rentNames`: services to rent or buy it. Shown at most 3 with
 * a "+N". With no offers: a show with an announced date ahead isn't "not streaming", it just isn't out ("Not streaming yet").
 */
export function showStatusLine(o: { streamNames: string[]; rentNames: string[]; soon: ShowSoon | null; country?: CountryCode }): { kind: ShowStatusKind; text: string } {
  const list = (names: string[]) => names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "");
  if (o.streamNames.length) return { kind: "streaming", text: `Streaming on ${list(o.streamNames)}` };
  if (o.rentNames.length) return { kind: "rentbuy", text: `Rent or buy on ${list(o.rentNames)}` };
  if (o.soon && !o.soon.out) return { kind: "soon", text: "Not streaming yet" };
  return { kind: "none", text: `Not streaming in ${countryShort(o.country ?? REFERENCE_COUNTRY)}` };
}

/** Episode count for the meta line and facts: "46 episodes". */
export const episodesLabel = (n: number | null): string | null => (n ? `${n} ${n === 1 ? "episode" : "episodes"}` : null);

/** "5 seasons · 46 episodes" for the Seasons fact. */
export function seasonsSummary(seasons: number | null, episodes: number | null): string | null {
  const s = seasons ? `${seasons} ${seasons === 1 ? "season" : "seasons"}` : null;
  return [s, episodesLabel(episodes)].filter(Boolean).join(" · ") || null;
}

/** TMDB's status as the facts show it ("Returning series", "In production"). */
export function statusLabel(status: string | null): string | null {
  if (!status) return null;
  return status === "Returning Series" ? "Returning series" : status;
}

/** The Air dates section: what to show, in order (Premiered, Latest season, Next season / episode, Final episode). Dates are YYYY-MM-DD. */
export function airDates(s: {
  status: string | null;
  firstAirDate: string | null;
  lastAirDate: string | null;
  latestSeason: { number: number; airDate: string } | null;
  nextSeason: { number: number; airDate: string } | null;
  nextEpisodeAirDate: string | null;
}): { label: string; date: string }[] {
  const out: { label: string; date: string }[] = [];
  if (s.firstAirDate) out.push({ label: "Premiered", date: s.firstAirDate });
  const ended = s.status === "Ended" || s.status === "Canceled";
  if (s.latestSeason && !(ended && s.latestSeason.airDate === s.firstAirDate)) out.push({ label: `Season ${s.latestSeason.number}`, date: s.latestSeason.airDate });
  if (!ended) {
    if (s.nextSeason) out.push({ label: `Season ${s.nextSeason.number} premieres`, date: s.nextSeason.airDate });
    else if (s.nextEpisodeAirDate) out.push({ label: "Next episode", date: s.nextEpisodeAirDate });
  } else if (s.lastAirDate) out.push({ label: s.status === "Canceled" ? "Canceled after" : "Final episode", date: s.lastAirDate });
  return out;
}

/**
 * The run line under the hero status: `runLine` (show-format.ts, short dates) but with the full date for a show that has ended
 * ("Ended · Latest season Jun 25, 2026"): an ended show's last season is a fact, not "this month".
 */
export function heroRunLine(s: { runLine: string | null; status: string | null; latestSeason: { airDate: string } | null }): string | null {
  if ((s.status === "Ended" || s.status === "Canceled") && s.latestSeason) return `${s.status} · Latest season ${fmtDate(s.latestSeason.airDate)}`;
  return s.runLine;
}
