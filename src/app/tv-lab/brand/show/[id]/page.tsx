import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SiteFooter } from "@/components/site-footer";
import { BrandHeader } from "../../_components/brand-header";
import { ModeTheme } from "../../_components/mode";
import { ShowDetailView } from "../../_components/show-detail";
import { showById, SHOWS } from "../../_data/shows";

export const metadata: Metadata = { title: "Matinee", robots: { index: false, follow: false } };

export function generateStaticParams() {
  return SHOWS.map((s) => ({ id: String(s.id) }));
}

/** A TV show page (mockup): the movie page's layout with TV facts, from static fixtures. The header floats over the hero artwork, as on movies. */
export default function ShowPage({ params }: PageProps<"/tv-lab/brand/show/[id]">) {
  return (
    <>
      <ModeTheme mode="tv" />
      <div className="relative flex-1">
        <BrandHeader mode="tv" overlay tabsOnPhone={false} />
        <main>
          <Suspense fallback={<div className="h-[360px] min-[701px]:h-[512px] min-[1180px]:h-[592px]" />}>
            <Show params={params} />
          </Suspense>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}

async function Show({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const show = /^\d{1,8}$/.test(id) ? showById(Number(id)) : undefined;
  if (!show) notFound();
  return <ShowDetailView show={show} />;
}
