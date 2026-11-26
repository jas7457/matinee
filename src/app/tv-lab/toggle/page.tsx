import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter } from "@/components/site-footer";
import { TODAY, tvCards, type TvCardData } from "./_data/shows";
import { FilterBar, GRID, GridHeading, PosterCard } from "./_components/browse";
import { LabHeader, SectionHead, type SectionKey } from "./_components/nav";

export const metadata: Metadata = { title: "TV · Matinee", robots: { index: false, follow: false } };

const daysAgo = (d: string, n: number) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - n);
  return t.toISOString().slice(0, 10);
};

function pick(section: "streaming" | "new" | "soon", all: TvCardData[]) {
  const recent = daysAgo(TODAY, 120);
  if (section === "new") return all.filter((c) => (c.latest && c.latest >= recent && c.latest <= TODAY && c.id !== 136315) || (c.next && c.next > TODAY));
  if (section === "soon") return all.filter((c) => c.next && c.next > TODAY);
  return all;
}
const HEADING = { streaming: "All streaming", new: "New seasons", soon: "Premiering soon" } as const;

export default function TvBrowse({ searchParams }: PageProps<"/tv-lab/toggle">) {
  return (
    <Suspense fallback={null}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).s;
  const s = (Array.isArray(raw) ? raw[0] : raw) as string | undefined;
  const section: "streaming" | "new" | "soon" = s === "new" || s === "soon" ? s : "streaming";
  const items = pick(section, tvCards());
  return (
    <>
      <LabHeader mode="tv" active={section as SectionKey} />
      <main className="flex-1">
        <SectionHead mode="tv" active={section as SectionKey} />
        <FilterBar pills={["Views", "All genres", "English", "Any status", "Minimum scores", "How you watch"]} count={items.length} noun={items.length === 1 ? "show" : "shows"} sort={section === "soon" ? "Soonest" : "Newest"} />
        <div className="wrap">
          <div className="mb-0 mt-8 min-[701px]:mt-[34px]">
            <GridHeading count={items.length} noun={items.length === 1 ? "show" : "shows"}>
              {HEADING[section]}
            </GridHeading>
          </div>
          <div className={GRID}>
            {items.map((c, i) => (
              <PosterCard key={c.id} priority={i < 6} c={{ title: c.name, posterPath: c.posterPath, chip: c.chip, sub: c.sub, scores: c.scores, services: c.services, href: c.href, tone: c.palette, chipHighlight: c.upcoming }} />
            ))}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
