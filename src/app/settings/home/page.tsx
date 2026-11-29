import type { Metadata } from "next";
import { db } from "@/db";
import { HomeSectionsSettings } from "@/components/account/home-sections-settings";
import { SettingsHeading } from "@/components/account/settings-section";
import { getHomeSections } from "@/lib/home-sections-prefs";
import { resolveSections } from "@/lib/home-sections";
import { settingsTitle } from "@/lib/page-title";
import { requireSettingsUser, SettingsPageBody } from "../_shared";

export const metadata: Metadata = { title: settingsTitle("home") };

export default function HomeSettingsPage() {
  return (
    <SettingsPageBody>
      <Content />
    </SettingsPageBody>
  );
}

async function Content() {
  const user = await requireSettingsUser("/settings/home");
  const sections = await getHomeSections(db, user.id).catch(() => resolveSections(null));
  return (
    <>
      <SettingsHeading>Home</SettingsHeading>
      <HomeSectionsSettings initial={sections} />
    </>
  );
}
