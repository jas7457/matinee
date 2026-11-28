import Link from "next/link";
import type { FilmographyEntry } from "@/lib/person";
import { Poster } from "../poster";

/** "Known for": their most notable movies and shows as small poster cards (shows carry a TV chip and open /tv/<id>); a swipeable row on phones. `years`: runs of the shows we hold ("2022–present"), by show id. */
export function KnownFor({ entries, years = {} }: { entries: FilmographyEntry[]; years?: Record<number, string> }) {
  if (!entries.length) return null;
  return (
    <section className="mt-12" aria-labelledby="known-for">
      <h2 id="known-for" className="mb-4 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
        Known for
      </h2>
      <ul className="no-scrollbar flex snap-x gap-3 overflow-x-auto pb-1 max-[700px]:-mx-4 max-[700px]:px-4 max-[700px]:scroll-px-4 min-[701px]:gap-4">
        {entries.map((e) => (
          <li key={`${e.media}${e.id}`} className="w-[118px] shrink-0 snap-start min-[701px]:w-[150px] min-[1181px]:w-[160px]">
            <Link href={`/${e.media === "tv" ? "tv" : "movie"}/${e.id}`} prefetch={false} className="group/k relative block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent-hi">
              <span className="block aspect-[2/3] overflow-hidden rounded-xl bg-s2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]">
                <span className="block size-full transition-transform duration-500 ease-out-soft group-hover/k:scale-[1.04]">
                  <Poster title={e.title} posterPath={e.posterPath} size="w342" />
                </span>
              </span>
              {e.media === "tv" && (
                <span className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center rounded-md border border-line-2 bg-bg/85 px-1.5 py-[4px] text-[11px] font-semibold leading-none text-fg">TV</span>
              )}
              <b className="mt-2 block truncate px-0.5 text-sm font-semibold leading-tight" title={e.title}>
                {e.title}
              </b>
              <span className="num mt-0.5 block px-0.5 text-xs text-fg-3">{(e.media === "tv" && years[e.id]) || e.year || "TBA"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
