import type { Metadata } from "next";
import { SectionsSettingsLab } from "@/components/home-sections/lab";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

// LAB ONLY (design lab "home sections"): the Settings mock. Nothing is saved. Removed once the owner has picked a design.
export const metadata: Metadata = { title: "Home sections (lab) · Matinee", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-4">
        <SectionsSettingsLab />
      </main>
      <SiteFooter />
    </>
  );
}
