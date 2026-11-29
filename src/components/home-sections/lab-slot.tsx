import { loadLabSections } from "@/lib/home-sections-lab";
import type { LabSections } from "@/lib/home-sections";
import { SectionsA, SectionsB } from "./lab";

/** LAB ONLY: the sections row for `?lab=sections-a|b`, built from real titles. Renders nothing when there is nothing to show. */
export async function LabSectionsSlot({ lab, scope, params, userId }: { userId?: string | null; lab: LabSections; scope: "home" | "theaters" | "tv"; params: Record<string, string> }) {
  const sections = (await loadLabSections(scope, params, lab.signedOut, userId)).filter((s) => s.items.length >= 3);
  if (!sections.length) return null;
  return lab.layout === "a" ? <SectionsA sections={sections} /> : <SectionsB sections={sections} />;
}
