import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/site-footer";
import { ShowPage } from "../../_components/show-detail";
import { FULL_IDS, getShow } from "../../_data";

export const metadata: Metadata = { title: "Matinee", robots: { index: false, follow: false } };

export function generateStaticParams() {
  return FULL_IDS.map((id) => ({ id: String(id) }));
}

export default async function Page({ params }: PageProps<"/tv-lab/wildcard/show/[id]">) {
  const { id } = await params;
  const show = /^\d{1,8}$/.test(id) && FULL_IDS.includes(Number(id)) ? getShow(Number(id)) : null;
  if (!show) notFound();
  return (
    <>
      <ShowPage show={show} />
      <SiteFooter />
    </>
  );
}
