import { COUNTRIES, parseCountry, REFERENCE_COUNTRY, type CountryCode } from "../lib/countries";

/** `--country=CA` of a script's arguments: the reference country when the flag is absent, an ERROR when it names something unknown (a typo must never quietly run the US step). */
export function countryFromArgs(argv: string[]): CountryCode {
  const flag = argv.find((a) => a === "--country" || a.startsWith("--country="));
  if (!flag) return REFERENCE_COUNTRY;
  const c = parseCountry(flag.split("=")[1]);
  if (!c) throw new Error(`Unknown country in "${flag}": use --country=<${Object.keys(COUNTRIES).join("|")}>`);
  return c;
}
