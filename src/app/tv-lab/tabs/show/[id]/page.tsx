import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/site-footer";
import { BottomBar } from "../../_components/bottom-bar";
import { ShowDetailView, showThemeOf } from "../../_components/show-detail";
import { TabsHeader } from "../../_components/tabs-header";
import { getShow, SHOW_IDS } from "../../_data";

export const metadata: Metadata = { title: "TV show · Matinee", robots: { index: false, follow: false } };

export function generateStaticParams() {
  return SHOW_IDS.map((id) => ({ id: String(id) }));
}

export default async function ShowPage({ params }: PageProps<"/tv-lab/tabs/show/[id]">) {
  const { id } = await params;
  const show = /^\d{1,8}$/.test(id) ? getShow(Number(id)) : undefined;
  if (!show) notFound();
  return (
    <>
      <div className="relative flex-1">
        {/* The header floats over the hero artwork and takes the show's poster accent, as on the movie page. TV is the active mode. */}
        <TabsHeader mode="tv" overlay accent={showThemeOf(show).vars["--accent"]} />
        <main>
          <ShowDetailView show={show} />
        </main>
      </div>
      <SiteFooter />
      <BottomBar mode="tv" />
    </>
  );
}
