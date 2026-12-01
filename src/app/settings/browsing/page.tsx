import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { BrowsingForm } from "@/components/account/browsing-form";
import { CountryField } from "@/components/account/country-field";
import { countryName, selectableCountries } from "@/lib/countries";
import { parseFilters } from "@/lib/movie-filters";
import { getFilterOptions } from "@/lib/movies-query";
import { settingsTitle } from "@/lib/page-title";
import { getCountry } from "@/lib/country-db";
import { getDefaults } from "@/lib/user-prefs";
import { loadHideRatings } from "@/lib/hide-ratings-db";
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
  const [{ prefs, user }, country] = await Promise.all([getDefaults(), getCountry()]);
  if (!user) redirect("/sign-in?next=/settings/browsing");
  const f = parseFilters(prefs);
  // The real value, not the page accessor (which answers "hidden" when the lookup fails): a failure here must not show the switch as on and let Save persist it.
  const [options, hideRatings] = await Promise.all([getFilterOptions(db, country, undefined, "home", null, f.services), loadHideRatings(db, user.id)]);
  return (
    <>
      <BrowsingForm title="Browsing" initial={{ services: f.services, languages: f.languages, released: f.released, minCritics: f.minCritics, minAudience: f.minAudience, minVotes: f.minVotes, hideRatings }} options={options} top={<CountryField value={country} countries={selectableCountries().map((code) => ({ code, name: countryName(code) }))} />} />
    </>
  );
}
