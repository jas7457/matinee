import type { Metadata } from "next";
import { Browse } from "./_components/browse";

export const metadata: Metadata = { title: "TV · Matinee", robots: { index: false, follow: false } };

export default function TvBrowse() {
  return <Browse medium="tv" />;
}
