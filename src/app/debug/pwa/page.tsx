import type { Metadata } from "next";
import { LinkLab } from "@/components/pwa/link-lab";

// Unlisted diagnostic (no links from the site except a quiet one on /credits, no sitemap); nothing secret and no sign-in needed.
export const metadata: Metadata = { title: "Link lab · Matinee", robots: { index: false, follow: false } };

export default function LinkLabPage() {
  return <LinkLab />;
}
