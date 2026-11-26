import type { Metadata } from "next";
import { BrowsePage } from "@/app/tv-lab/tabs/_components/browse-page";
import { TV_STREAMING } from "@/app/tv-lab/tabs/_data";

export const metadata: Metadata = { title: "TV · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return <BrowsePage mode="tv" section="streaming" items={TV_STREAMING} pills={["All genres", "English", "Any network", "Any status", "Minimum scores"]} sort="Latest season" noun="shows" />;
}
