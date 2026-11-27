/**
 * Maps raw TMDB (JustWatch) providers onto the clean services shown in the filter.
 *
 * Edit SERVICES below. A provider matches a service by TMDB provider id OR by
 * its normalised name (see normalizeProviderName) equal to one of `names`.
 * Anything unmatched gets its own service automatically (key = slug of the name).
 */

export interface ServiceDef {
  key: string;
  name: string;
  /** Shown first in the UI (isFeatured). */
  featured?: boolean;
  /** Lower = earlier. Featured use 10–60; everything else 1000. */
  order?: number;
  /** TMDB provider ids. The first one supplies the logo. */
  providerIds?: number[];
  /** Extra lowercase names that map here (after suffix stripping). */
  names?: string[];
}

export const SERVICES: ServiceDef[] = [
  // ── Featured (must-haves) ──
  { key: "netflix", name: "Netflix", featured: true, order: 10, providerIds: [8, 1796], names: ["netflix"] },
  // Prime Video subscription. Channels sold inside Prime ("X Amazon Channel") map to X, not here.
  { key: "prime-video", name: "Prime Video", featured: true, order: 20, providerIds: [9, 119, 2100], names: ["amazon prime video", "prime video"] },
  // Apple TV *subscription* (formerly Apple TV+).
  { key: "apple-tv", name: "Apple TV", featured: true, order: 30, providerIds: [350], names: ["apple tv plus", "apple tv+"] },
  { key: "disney-plus", name: "Disney+", featured: true, order: 40, providerIds: [337], names: ["disney plus", "disney+"] },
  { key: "hbo-max", name: "HBO Max", featured: true, order: 50, providerIds: [1899, 384, 1825], names: ["max", "hbo max", "hbo"] },
  { key: "hulu", name: "Hulu", featured: true, order: 60, providerIds: [15], names: ["hulu"] },

  // ── Stores (rent/buy) kept separate from subscriptions of the same brand ──
  { key: "apple-tv-store", name: "Apple TV Store", providerIds: [2], names: ["apple tv", "apple itunes"] },
  { key: "amazon-video", name: "Amazon Video", providerIds: [10], names: ["amazon video"] },
  { key: "fandango-at-home", name: "Fandango At Home", providerIds: [7], names: ["fandango at home", "vudu", "fandango at home free"] },
  { key: "google-play", name: "Google Play Movies", providerIds: [3], names: ["google play movies"] },
  { key: "youtube", name: "YouTube", providerIds: [192], names: ["youtube"] },

  // ── Other subscription / free services (merged variants) ──
  { key: "paramount-plus", name: "Paramount+", featured: true, order: 70, providerIds: [531], names: ["paramount plus", "paramount+", "paramount+ with showtime", "paramount plus premium", "paramount plus essential", "paramount plus with showtime"] },
  { key: "peacock", name: "Peacock", featured: true, order: 80, providerIds: [386, 387], names: ["peacock", "peacock premium", "peacock premium plus"] },
  { key: "tubi", name: "Tubi", providerIds: [73], names: ["tubi tv", "tubi"] },
  { key: "pluto-tv", name: "Pluto TV", providerIds: [300], names: ["pluto tv"] },
  { key: "amc-plus", name: "AMC+", names: ["amc plus", "amc+"] },
  { key: "mgm-plus", name: "MGM+", names: ["mgm plus", "mgm+"] },
  { key: "starz", name: "Starz", names: ["starz"] },
  { key: "shudder", name: "Shudder", names: ["shudder"] },
  { key: "mubi", name: "MUBI", names: ["mubi"] },
  { key: "criterion-channel", name: "Criterion Channel", names: ["criterion channel"] },
  { key: "roku-channel", name: "The Roku Channel", providerIds: [207], names: ["the roku channel", "roku channel"] },
];

/** Services whose offers are free (with ads): "Free" in "How you watch", also on Coming soon premieres. */
export const FREE_SERVICE_KEYS = ["tubi", "pluto-tv", "roku-channel"] as const;

/**
 * Brand colors for selected service tiles ("#rrggbb", tuned for the dark page). Hand-picked here for the featured eight;
 * every other service gets a color extracted from its TMDB logo at sync time (services.brand_color). Entries here win.
 */
export const BRAND_COLORS: Record<string, string> = {
  netflix: "#e5252f",
  "prime-video": "#1a98ff",
  "apple-tv": "#c4cad6",
  "disney-plus": "#2a8fc4",
  "hbo-max": "#8f55ff",
  hulu: "#1fcf7c",
  "paramount-plus": "#2f7bff",
  peacock: "#f2b632",
};

/** The brand color to use for a service: the hand-picked one, else the stored (logo-derived) one, else null. */
export function brandColorFor(key: string, stored: string | null | undefined): string | null {
  return BRAND_COLORS[key] ?? stored ?? null;
}

/** Suffixes TMDB appends to variants of the same service (case-insensitive, repeatable). */
const VARIANT_SUFFIXES = [
  / amazon channel$/,
  / apple tv channel$/,
  / roku premium channel$/,
  / standard with ads$/,
  / basic with ads$/,
  / premium plus$/,
  / with ads$/,
  / free$/,
];

/** "HBO Max Amazon Channel" → "hbo max"; "Netflix Standard with Ads" → "netflix". */
export function normalizeProviderName(name: string): string {
  let n = name.trim().toLowerCase();
  let changed = true;
  while (changed) {
    changed = false;
    for (const re of VARIANT_SUFFIXES) {
      const next = n.replace(re, "");
      if (next !== n && next.length > 0) {
        n = next;
        changed = true;
      }
    }
  }
  return n;
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export interface MappedService {
  key: string;
  name: string;
  isFeatured: boolean;
  sortOrder: number;
}

const byId = new Map<number, ServiceDef>();
const byName = new Map<string, ServiceDef>();
for (const s of SERVICES) {
  for (const id of s.providerIds ?? []) byId.set(id, s);
  for (const n of s.names ?? []) byName.set(n, s);
}

/** "Apple TV Amazon Channel" etc. is the Apple TV *subscription* sold inside another platform, not the store. */
const APPLE_TV_CHANNEL = /^apple tv( plus|\+| \+)? (amazon|roku premium) channel$/i;

export function mapProvider(provider: { provider_id: number; provider_name: string }): MappedService {
  if (APPLE_TV_CHANNEL.test(provider.provider_name.trim())) {
    const tv = SERVICES.find((s) => s.key === "apple-tv")!;
    return { key: tv.key, name: tv.name, isFeatured: true, sortOrder: tv.order ?? 1000 };
  }
  const normalized = normalizeProviderName(provider.provider_name);
  const def = byId.get(provider.provider_id) ?? byName.get(normalized);
  if (def) return { key: def.key, name: def.name, isFeatured: !!def.featured, sortOrder: def.order ?? 1000 };
  // Unmapped: its own service, named after the cleaned-up provider (original casing when unchanged).
  const name = normalized === provider.provider_name.trim().toLowerCase() ? provider.provider_name.trim() : titleCase(normalized);
  return { key: slugify(normalized) || `provider-${provider.provider_id}`, name, isFeatured: false, sortOrder: 1000 };
}

function titleCase(s: string) {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/**
 * Live-TV bundles (cable-style apps: Philo, Spectrum On Demand, YouTube TV, fuboTV, …). TMDB lists them as streaming "providers" for
 * thousands of cable-network shows; they are a way to watch a channel, not a service you pick a show by, so the TV pages hide them
 * from the services strip and from the logos next to a show that is also on a real service.
 */
export const LIVE_TV_NAME = /^(philo|spectrum on demand|youtube tv|fubotv|fubo|directv|dish|sling tv|xfinity|cox|frndly|vidgo|hulu \+ live tv|at&t tv)\b/i;
export const isLiveTvService = (name: string): boolean => LIVE_TV_NAME.test(name.trim());

/** Our service key for a name when it is one of the SERVICES above (a network name like "Netflix" or "HBO"), else null. */
export function knownServiceKey(name: string): string | null {
  return byName.get(normalizeProviderName(name))?.key ?? null;
}

/** Provider id whose logo represents a service (the first listed in SERVICES). */
export function primaryProviderId(serviceKey: string): number | undefined {
  return SERVICES.find((s) => s.key === serviceKey)?.providerIds?.[0];
}
