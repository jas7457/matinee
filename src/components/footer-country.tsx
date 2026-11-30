import { connection } from "next/server";
import { countryName, selectableCountries } from "@/lib/countries";
import { getCountry } from "@/lib/country-db";
import { fallbackFootnote } from "@/lib/date-fallback";
import { CountrySwitch } from "./country-switch";

/**
 * The footer's country choice and, for a viewer outside the reference country, the footnote that explains the `*` on borrowed dates
 * ("* US date: no Canadian date announced yet"). The footnote is always in the page but hidden by CSS (`.date-fallback-note` in
 * globals.css) unless a card on the page carries a `data-date-fallback` marker. Read at request time (cookie / account).
 */
export async function FooterCountry() {
  await connection();
  const country = await getCountry();
  const note = fallbackFootnote(country);
  return (
    <>
      {note && <p className="date-fallback-note order-first basis-full text-[12px] text-fg-3">{note}</p>}
      <div className="basis-full text-[13px]">
        <CountrySwitch value={country} countries={selectableCountries().map((code) => ({ code, name: countryName(code) }))} />
      </div>
    </>
  );
}
