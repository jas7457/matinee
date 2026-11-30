/**
 * Direct "watch it here" links from the Streaming Availability API (Movie of the Night, v4).
 * Pure helpers (no I/O): map their services onto OUR service keys, pick the best link per service, build URLs.
 */
import { REFERENCE_COUNTRY, tmdbRegion, type CountryCode } from "./countries";
import { mapProvider, slugify } from "./services";

/** How we store a link's type (same vocabulary as `availability.type`, except TMDB's "ads" is plain "free"). */
export type LinkType = "flatrate" | "free" | "rent" | "buy";
export const LINK_TYPES: LinkType[] = ["flatrate", "free", "rent", "buy"];

export interface SaStreamingOption {
  service: { id: string; name?: string };
  type: string; // subscription | free | rent | buy | addon
  addon?: { id: string; name?: string } | null;
  link?: string | null;
  videoLink?: string | null;
}

export interface WatchLinkRow {
  serviceKey: string;
  type: LinkType;
  link: string;
  videoLink: string | null;
}

/**
 * Their service id → our service key (src/lib/services.ts).
 * A string applies to every type; an object splits by their streaming type.
 * Their services that aren't listed here get a slug of their id (see mapSaService), so nothing crashes.
 * Verified against GET /v4/countries/us (20 services).
 */
export const SA_SERVICES: Record<string, string | { subscription?: string; free?: string; rent?: string; buy?: string }> = {
  netflix: "netflix",
  prime: { subscription: "prime-video", free: "prime-video", rent: "amazon-video", buy: "amazon-video" },
  disney: "disney-plus",
  hbo: "hbo-max",
  hulu: "hulu",
  apple: { subscription: "apple-tv", rent: "apple-tv-store", buy: "apple-tv-store" },
  roku: "roku-channel",
  peacock: "peacock",
  paramount: "paramount-plus",
  starz: "starz",
  mubi: "mubi",
  britbox: "britbox",
  curiosity: "curiosity-stream",
  discovery: "discovery-plus",
  plutotv: "pluto-tv",
  tubi: "tubi",
  crunchyroll: "crunchyroll",
  criterion: "criterion-channel",
  amc: "amc-plus",
  zee5: "zee5",
};

/**
 * Channels sold *inside* another service (Prime Video Channels, Hulu add-ons, …) count as the channel itself
 * (an HBO Max add-on in Prime = our `hbo-max`, like TMDB's "HBO Max Amazon Channel").
 * Mapped by add-on name through the same rules as TMDB providers; these names need a nudge.
 */
const ADDON_NAME_OVERRIDES: Record<string, string> = {
  "apple tv": "apple-tv", // Apple TV subscription sold in Prime / Roku (not the rent/buy store)
  showtime: "paramount-plus",
  "paramount+ with showtime": "paramount-plus",
  "peacock premium plus": "peacock",
  starz: "starz",
};

function mapAddon(addon: { id: string; name?: string }): string {
  const name = (addon.name ?? addon.id).trim();
  const override = ADDON_NAME_OVERRIDES[name.toLowerCase()];
  if (override) return override;
  return mapProvider({ provider_id: -1, provider_name: name }).key || slugify(addon.id);
}

/** Our service key for one of their streaming options, or null when it can't be mapped (unknown type, no key). */
export function mapSaService(o: Pick<SaStreamingOption, "service" | "type" | "addon">): { key: string; type: LinkType; viaAddon: boolean } | null {
  const type: LinkType | null =
    o.type === "subscription" || o.type === "addon" ? "flatrate" : o.type === "free" ? "free" : o.type === "rent" ? "rent" : o.type === "buy" ? "buy" : null;
  if (!type) return null;
  if (o.type === "addon") {
    if (!o.addon?.id) return null;
    return { key: mapAddon(o.addon), type, viaAddon: true };
  }
  const entry = SA_SERVICES[o.service.id];
  let key: string | undefined;
  if (typeof entry === "string") key = entry;
  else if (entry) key = entry[o.type as "subscription" | "free" | "rent" | "buy"];
  // Unknown service (or a type the table doesn't cover): keep it under a slug.
  key ??= slugify(o.service.name ?? o.service.id) || slugify(o.service.id);
  return key ? { key, type, viaAddon: false } : null;
}

/**
 * One link per (our service, type). A direct offer beats the same service reached through an add-on
 * (e.g. HBO Max's own page beats HBO Max inside Prime); otherwise the first one wins.
 */
export function toWatchLinkRows(options: SaStreamingOption[] | null | undefined): WatchLinkRow[] {
  const best = new Map<string, { row: WatchLinkRow; viaAddon: boolean }>();
  for (const o of options ?? []) {
    if (!o.link || !/^https?:\/\//i.test(o.link)) continue;
    const m = mapSaService(o);
    if (!m) continue;
    const id = `${m.key}|${m.type}`;
    const cur = best.get(id);
    if (cur && (!cur.viaAddon || m.viaAddon)) continue;
    best.set(id, { row: { serviceKey: m.key, type: m.type, link: o.link, videoLink: o.videoLink ?? null }, viaAddon: m.viaAddon });
  }
  return [...best.values()].map((b) => b.row);
}

/** Our service keys the API covers directly (used to spot movies where TMDB lists a service we have no link for). */
export const COVERED_SERVICE_KEYS: string[] = [
  ...new Set(
    Object.values(SA_SERVICES)
      .flatMap((v) => (typeof v === "string" ? [v] : Object.values(v)))
      .filter((k): k is string => !!k),
  ),
];

/** TMDB's JustWatch-powered "where to watch" page: the fallback when we have no direct link. */
export function tmdbWatchUrl(tmdbId: number, country: CountryCode = REFERENCE_COUNTRY): string {
  return `https://www.themoviedb.org/movie/${tmdbId}/watch?locale=${tmdbRegion(country)}`;
}

const TYPE_PREFERENCE: LinkType[] = ["flatrate", "free", "rent", "buy"];

/**
 * The link to open for a service tile. `wanted` is the group the tile sits in ("ads" counts as "free");
 * prefer that type's link, else any link for the service (subscription first, then free, rent, buy).
 */
export function pickWatchUrl(
  links: { type: string; link: string }[] | undefined,
  wanted: string,
  tmdbId: number,
  country: CountryCode = REFERENCE_COUNTRY,
): { url: string; direct: boolean } {
  const want: LinkType = wanted === "ads" ? "free" : (wanted as LinkType);
  const exact = links?.find((l) => l.type === want);
  if (exact) return { url: exact.link, direct: true };
  const any = [...(links ?? [])].sort((a, b) => TYPE_PREFERENCE.indexOf(a.type as LinkType) - TYPE_PREFERENCE.indexOf(b.type as LinkType))[0];
  if (any) return { url: any.link, direct: true };
  return { url: tmdbWatchUrl(tmdbId, country), direct: false };
}
