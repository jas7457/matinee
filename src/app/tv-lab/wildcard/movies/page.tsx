import type { Metadata } from "next";
import { Browse } from "../_components/browse";

export const metadata: Metadata = { title: "Movies · Matinee", robots: { index: false, follow: false } };

export default function MoviesBrowse() {
  return <Browse medium="movies" />;
}
