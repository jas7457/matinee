import Link from "next/link";
import { Poster } from "@/components/poster";
import { PosterScores } from "@/components/scores";
import { ServiceLogo } from "@/components/service-logo";
import type { BrowseItem } from "../_data";

/** A poster card, copied from MovieCard and trimmed to static data: chip (top left), score strip, title, one line, service logos. */
export function PosterCard({ item, priority = false }: { item: BrowseItem; priority?: boolean }) {
  const title = item.href ? (
    <Link href={item.href} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
      {item.title}
    </Link>
  ) : (
    item.title
  );
  return (
    <article className="poster-card rise group/card @container/card relative min-w-0">
      <div className="poster-frame relative aspect-[2/3] overflow-hidden rounded-xl bg-s2">
        <div className="size-full transition-transform duration-500 ease-out-soft group-hover/card:scale-[1.035]">
          <Poster title={item.title} posterPath={item.posterPath} priority={priority} />
        </div>
        <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />
        <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-lg border border-line-2 bg-bg/85 py-[5px] pl-2 pr-2.5 text-xs font-semibold leading-none text-fg">
          <i aria-hidden className="size-1.5 rounded-full bg-[#8f9bb3]" />
          {item.chip}
        </span>
        <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center justify-start gap-x-3.5 rounded-[10px] has-[>:nth-child(3)]:justify-between has-[>:nth-child(3)]:gap-x-1 border border-line-2 bg-bg/90 px-2 py-[7px] @[190px]/card:px-2.5">
          <PosterScores movie={item.scores} />
        </div>
      </div>
      <div className="px-0.5 pt-2.5">
        <h3 className="truncate text-sm font-semibold leading-tight tracking-[-0.005em]" title={item.title}>
          {title}
        </h3>
        <p className="mt-1 truncate text-xs text-fg-3">{item.sub}</p>
        {item.logos.length > 0 && (
          <div className="relative mt-2 flex items-center gap-1">
            {item.logos.map((l) => (
              <ServiceLogo key={l.id} name={l.name} logoPath={l.logo} />
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
