import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { BrowsingForm } from "@/components/account/browsing-form";
import { SettingsHeading } from "@/components/account/settings-section";
import { parseFilters } from "@/lib/movie-filters";
import { getFilterOptions } from "@/lib/movies-query";
import { settingsTitle } from "@/lib/page-title";
import { getDefaults } from "@/lib/user-prefs";
import { SettingsPageBody } from "../_shared";

export const metadata: Metadata = { title: settingsTitle("browsing") };

export default function BrowsingPage() {
  return (
    <SettingsPageBody>
      <Content />
    </SettingsPageBody>
  );
}

async function Content() {
  await connection();
  const { prefs, user } = await getDefaults();
  if (!user) redirect("/sign-in?next=/settings/browsing");
  const f = parseFilters(prefs);
  const options = await getFilterOptions(db);
  return (
    <>
      <SettingsHeading>Browsing</SettingsHeading>
      <BrowsingForm initial={{ services: f.services, languages: f.languages, released: f.released, minCritics: f.minCritics, minAudience: f.minAudience, minVotes: f.minVotes }} options={options} />
    </>
  );
}
