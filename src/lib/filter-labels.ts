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
