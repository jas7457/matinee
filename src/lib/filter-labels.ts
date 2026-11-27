/** Text for the filter pills. */

const MIN_NAMES = { rt: "Tomatometer", pop: "Popcornmeter", imdb: "IMDb" } as const;

/**
 * The "Scores" pill: "Any score" by default, "Tomatometer 90+" for one minimum, "2 minimums" for several.
 * `customTrust` = the review-count minimums were changed from their defaults (counts as one more).
 */
export function scoresPillLabel(mins: Partial<Record<keyof typeof MIN_NAMES, string | undefined>>, customTrust: boolean): string {
  const set = (Object.keys(MIN_NAMES) as (keyof typeof MIN_NAMES)[]).filter((k) => Number(mins[k]) > 0);
  const n = set.length + (customTrust ? 1 : 0);
  if (n === 0) return "Any score";
  if (n === 1) return set.length ? `${MIN_NAMES[set[0]]} ${mins[set[0]]}+` : "Custom minimums";
  return `${n} minimums`;
}

/** "Comedy", "Comedy +1", or the fallback when nothing is picked. */
export function pickedLabel(names: readonly string[], none: string): string {
  return names.length === 0 ? none : names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`;
}

/** The visitor's saved services (profile defaults) turn the big "My services" tile row into the compact Services pill. Signed out, or nothing saved: the tile row stays (it's onboarding). */
export function usesCompactServices(signedIn: boolean, savedServices: readonly string[]): boolean {
  return signedIn && savedServices.length > 0;
}

type PillService = { key: string; name: string; logoPath: string | null };

/** How many logos the Services pill shows before "+N". */
export const PILL_LOGOS = 3;

/**
 * The Services pill: the selected services as up to three small logos plus "+N" ([N][P][H] +2), or "All services".
 * `text` is the same thing in words (accessible name): "Netflix, Prime Video, Hulu +2".
 */
export function servicesPill(selected: readonly string[], services: readonly PillService[]): { all: boolean; logos: PillService[]; more: number; text: string } {
  if (selected.length === 0) return { all: true, logos: [], more: 0, text: "All services" };
  const by = new Map(services.map((s) => [s.key, s]));
  const picked = selected.map((k) => by.get(k) ?? { key: k, name: k, logoPath: null });
  const logos = picked.slice(0, PILL_LOGOS);
  const more = picked.length - logos.length;
  return { all: false, logos, more, text: `${logos.map((s) => s.name).join(", ")}${more ? ` +${more}` : ""}` };
}
