import type { CountryCode } from "@/lib/countries";
import { heroStatusText, type ReleaseStatus } from "@/lib/movie-status";
import type { WhereGroup } from "@/lib/movies-query";
import { uniqueServices } from "../movie-card";

/** One line under the meta row: where this movie stands right now (streaming on …, in theaters, coming <date>, not streaming). */
export function HeroStatus({ status, where, country }: { status: ReleaseStatus; where: WhereGroup[]; country: CountryCode }) {
  let text = heroStatusText(status, country);
  if (status.kind === "streaming") {
    const groups = where.filter((g) => (status.rentBuyOnly ? g.type === "rent" || g.type === "buy" : g.type === "stream" || g.type === "free"));
    const names = uniqueServices({ where: groups }).map((s) => s.name);
    if (names.length) {
      const shown = names.slice(0, 3).join(", ");
      text = status.rentBuyOnly ? `Rent or buy on ${shown}` : `Streaming on ${shown}`;
      if (names.length > 3) text += ` +${names.length - 3}`;
    }
  }
  return (
    <p data-status={status.kind} className="mt-2.5 flex items-center gap-2 text-[15px] font-medium text-fg [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
      <i aria-hidden className={`size-2 shrink-0 rounded-full ${status.kind === "none" ? "bg-fg-3" : "bg-accent"}`} />
      <span>{text}</span>
    </p>
  );
}
