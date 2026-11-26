import type { Metadata } from "next";
import { BrowsePage } from "@/app/tv-lab/tabs/_components/browse-page";
import { TV_COMING_SOON } from "@/app/tv-lab/tabs/_data";

export const metadata: Metadata = { title: "Upcoming · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return <BrowsePage mode="tv" section="soon" items={TV_COMING_SOON} pills={["All genres", "English", "Any network", "Minimum scores"]} sort="Soonest" noun="shows" />;
}
