import type { Metadata } from "next";
import { Browse } from "./_components/browse";

export const metadata: Metadata = { title: "Streaming · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return <Browse active="tv-streaming" />;
}
