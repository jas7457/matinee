import type { Metadata } from "next";
import { BrowsePage } from "@/app/tv-lab/tabs/_components/browse-page";
import { MOVIES_THEATERS } from "@/app/tv-lab/tabs/_data";

export const metadata: Metadata = { title: "In theaters · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return <BrowsePage mode="movies" section="theaters" items={MOVIES_THEATERS} pills={["All genres", "English", "Minimum scores"]} sort="Newest in theaters" noun="movies" />;
}
