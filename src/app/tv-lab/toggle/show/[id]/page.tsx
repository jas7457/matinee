import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SHOW_IDS } from "../../_data/shows";
import { ShowDetailView } from "../../_components/show-detail";

export const metadata: Metadata = { title: "Matinee", robots: { index: false, follow: false } };

/** Only the three fixture shows exist; everything is prerendered from the saved TMDB JSON (no API at request time). */
export function generateStaticParams() {
  return SHOW_IDS.map((id) => ({ id: String(id) }));
}

export default async function ShowPage({ params }: PageProps<"/tv-lab/toggle/show/[id]">) {
  const { id } = await params;
  if (!SHOW_IDS.includes(Number(id))) notFound();
  return <ShowDetailView id={Number(id)} />;
}
