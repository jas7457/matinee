import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getHideRatings } from "@/lib/hide-ratings-db";
import type { RawParams, Scope, When } from "@/lib/movie-filters";
import { SECTIONS, type Section, type Side } from "@/lib/nav";
import { WhenSwitch } from "./when-switch";

/** The page a title row belongs to: the two movie sections, or TV's one ("Streaming"). */
export type HeadScope = Scope | "tv";

const COPY: Record<HeadScope, { side: Side; section: string; now: string; soon: string; /** The same lines for "Hide ratings": nothing about scores. */ quiet: { now: string; soon: string } }> = {
  theaters: {
    side: "movies",
    section: "theaters",
    now: "What’s playing in US theaters now, with real scores. No showtimes.",
    soon: "Opening in US theaters in the coming months, soonest first. Trailers and early scores.",
    quiet: { now: "What’s playing in US theaters now. No showtimes.", soon: "Opening in US theaters in the coming months, soonest first." },
  },
  home: {
    side: "movies",
    section: "home",
    now: "New movies you can watch tonight, with real scores.",
    soon: "Announced US home dates only: streaming premieres and digital releases, with early scores.",
    quiet: { now: "New movies you can watch tonight.", soon: "Announced US home dates only: streaming premieres and digital releases." },
  },
  tv: {
    side: "tv",
    section: "streaming",
    now: "Shows you can watch tonight, newest seasons first, with real scores.",
    soon: "Announced new and returning seasons, with premiere dates when they’re official.",
    quiet: { now: "Shows you can watch tonight, newest seasons first.", soon: "Announced new and returning seasons, with premiere dates when they’re official." },
  },
};

const TITLE = "shrink-0 whitespace-nowrap text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] max-[700px]:text-[22px]";

/**
 * The page title area, one level below the header: this side's sections as large title tabs (the current one is the H1, the others
 * sit muted beside it and are links, like Apple Music / the App Store), the Now / Coming soon switch on the right, and a one-line
 * description. A side with a single section (TV: "Streaming") shows just the title.
 */
export function PageHead({ scope, when, hideRatings = false }: { scope: HeadScope; when: When; hideRatings?: boolean }) {
  const c = COPY[scope];
  const sections: Section[] = SECTIONS[c.side];
  return (
    <div className="wrap pb-5 pt-1.5 max-[700px]:pb-4 max-[700px]:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <nav aria-label={c.side === "tv" ? "TV sections" : "Movie sections"} className="no-scrollbar -mx-1 -my-2 flex min-w-0 items-baseline gap-5 overflow-x-auto px-1 py-2 min-[701px]:gap-8">
          {sections.map((s) =>
            s.key === c.section ? (
              <h1 key={s.key} aria-current="page" className={TITLE}>
                {s.label}
              </h1>
            ) : (
              <Link key={s.key} href={s.href} className={`${TITLE} hit press text-fg-3 transition-colors hover:text-fg-2`}>
                {s.label}
              </Link>
            ),
          )}
        </nav>
        <WhenSwitch scope={scope} when={when} />
      </div>
      <p className="mt-2.5 max-w-[60ch] text-[15px] leading-snug text-fg-3">{(hideRatings ? c.quiet : c)[when === "soon" ? "soon" : "now"]}</p>
    </div>
  );
}

async function Resolved({ scope, searchParams }: { scope: HeadScope; searchParams: Promise<RawParams> }) {
  const raw = await searchParams;
  const w = Array.isArray(raw.when) ? raw.when[0] : raw.when;
  // "Hide ratings": the one-line description doesn't talk about scores either (the session is read after the shell was prerendered).
  await connection();
  return <PageHead scope={scope} when={w === "soon" ? "soon" : "now"} hideRatings={await getHideRatings()} />;
}

/** The title shows at once (prerendered, "Now"); the switch settles on the URL's view as soon as the search params are known. */
export function PageHeadSlot({ scope, searchParams }: { scope: HeadScope; searchParams: Promise<RawParams> }) {
  return (
    // The fallback (prerendered, for everybody) uses the neutral lines: it can't know whether this visitor hides ratings, and "with real scores" must not flash for them.
    <Suspense fallback={<PageHead scope={scope} when="now" hideRatings />}>
      <Resolved scope={scope} searchParams={searchParams} />
    </Suspense>
  );
}
