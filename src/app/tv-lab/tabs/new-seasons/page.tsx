import type { Metadata } from "next";
import { BrowsePage } from "@/app/tv-lab/tabs/_components/browse-page";
import { TV_NEW_SEASONS } from "@/app/tv-lab/tabs/_data";

export const metadata: Metadata = { title: "New seasons · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return <BrowsePage mode="tv" section="new" items={TV_NEW_SEASONS} pills={["All genres", "English", "Any network", "Any status", "Minimum scores"]} sort="Newest" noun="shows" />;
}
