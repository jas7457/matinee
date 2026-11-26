import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/site-footer";
import { GroupedHeader } from "../../_components/grouped-header";
import { ShowDetailView, showTheme } from "../../_components/show-detail";
import { getShow, SHOW_IDS } from "../../_data/shows";

export const metadata: Metadata = { title: "Show · Matinee", robots: { index: false, follow: false } };

export function generateStaticParams() {
  return SHOW_IDS.map((id) => ({ id: String(id) }));
}

export default async function ShowPage({ params }: PageProps<"/tv-lab/grouped/show/[id]">) {
  const { id } = await params;
  const show = /^\d{1,8}$/.test(id) ? getShow(Number(id)) : null;
  if (!show) notFound();
  return (
    <>
      {/* The header floats over the hero artwork and takes the poster's accent, like the movie page. */}
      <div className="relative flex-1">
        <GroupedHeader overlay medium="tv" accent={showTheme(show).vars["--accent"]} />
        <main>
          <ShowDetailView show={show} />
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
