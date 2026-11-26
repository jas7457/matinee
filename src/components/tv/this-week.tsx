import Link from "next/link";
import { db } from "@/db";
import { addDays, todayUS } from "@/lib/format";
import { dropLabel, fmtWeekdayDate } from "@/lib/tv-ui";
import { getTvSchedule } from "@/lib/tv-watch";
import { Check } from "../icons";
import { Poster } from "../poster";

/**
 * "This week on your shows": the release days of the viewer's shows (Want to watch, Watching, Watched) in the next 7 days, soonest first,
 * grouped by day. A compact list, no cards: day, poster, show, what comes out, a check when it's already watched. Nothing → nothing rendered.
 */
export async function ThisWeek({ userId }: { userId: string }) {
  const today = todayUS();
  const items = await getTvSchedule(db, userId, today, addDays(today, 6)).catch(() => []);
  if (!items.length) return null;
  const days = Map.groupBy(items, (i) => i.date);
  return (
    <section aria-labelledby="this-week" className="mb-8">
      <h2 id="this-week" className="mb-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
        This week on your shows
      </h2>
      <div className="max-w-[720px] border-t border-line">
        {[...days.entries()].map(([date, list]) => (
          <div key={date} className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-4 border-b border-line py-3 max-[700px]:grid-cols-[68px_minmax(0,1fr)]">
            <p className="num pt-1 text-[13px] leading-snug text-fg-3">{date === today ? "Today" : fmtWeekdayDate(date, today)}</p>
            <ul className="space-y-2.5">
              {list.map((i) => (
                <li key={`${i.showId}-${i.season}-${i.first}`}>
                  <Link href={`/tv/${i.showId}?season=${i.season}#seasons`} className="group flex items-center gap-3">
                    <span className="relative h-[42px] w-7 shrink-0 overflow-hidden rounded-md bg-s2 ring-1 ring-white/10">
                      <Poster title={i.showName} posterPath={i.posterPath} size="w185" />
                    </span>
                    <span className="min-w-0 flex-1 text-[15px] leading-snug">
                      <b className="font-semibold group-hover:underline">{i.showName}</b>
                      <span className="block truncate text-[13px] text-fg-3">{dropLabel(i)}</span>
                    </span>
                    {i.watched && <Check className="size-4 shrink-0 text-fg-3" />}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
