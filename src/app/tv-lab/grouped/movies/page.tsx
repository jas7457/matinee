import type { Metadata } from "next";
import { Browse } from "../_components/browse";

export const metadata: Metadata = { title: "At home · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return <Browse active="movies-home" />;
}
