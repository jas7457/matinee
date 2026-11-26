import type { Metadata } from "next";
import { BrowsePage } from "@/app/tv-lab/tabs/_components/browse-page";
import { MOVIES_HOME } from "@/app/tv-lab/tabs/_data";

export const metadata: Metadata = { title: "Movies · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return <BrowsePage mode="movies" section="home" items={MOVIES_HOME} pills={["Views", "All genres", "English", "Any year", "Any length", "Minimum scores", "Any way"]} sort="Newest" noun="movies" />;
}
