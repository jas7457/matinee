/**
 * Browser tab titles (and link-preview text). Every page reads "<what it is> · Matinee"; the bare "Matinee" is only a fallback.
 * Pure helpers here; pages call them from `generateMetadata`.
 */
import type { Metadata } from "next";
import { SETTINGS_SECTIONS, type SettingsSlug } from "./settings-sections";

export const BRAND = "Matinee";

/** "<part> · <part> · Matinee", skipping empty parts. */
export function pageTitle(...parts: (string | null | undefined)[]): string {
  return [...parts.map((p) => p?.trim()).filter((p): p is string => !!p), BRAND].join(" · ");
}

/** A Settings page: "Notifications · Settings · Matinee"; the phone list at `/settings` is just "Settings · Matinee". */
export function settingsTitle(slug?: SettingsSlug): string {
  return slug ? pageTitle(SETTINGS_SECTIONS.find((s) => s.slug === slug)?.title, "Settings") : pageTitle("Settings");
}

export type ListScope = "home" | "theaters" | "tv";

/** The browse lists: At Home / In Theaters / TV, and their Coming soon views. */
export function listTitle(scope: ListScope, when: string | undefined): string {
  const soon = when === "soon";
  if (scope === "theaters") return pageTitle(soon ? "Coming Soon to Theaters" : "In Theaters");
  if (scope === "tv") return pageTitle(soon ? "Coming Soon on TV" : "TV");
  return pageTitle(soon ? "Coming Soon at Home" : "Movies at Home");
}

/** "The Odyssey (2026)": the year when we know it. */
export function titleWithYear(name: string, date: string | null | undefined): string {
  const year = date && /^\d{4}/.test(date) ? date.slice(0, 4) : null;
  return year ? `${name} (${year})` : name;
}

/** Search: the query in quotes (cut to a sane length), or just "Search". */
export function searchTitle(q: string | undefined): string {
  const t = (q ?? "").replace(/\s+/g, " ").trim();
  if (!t) return pageTitle("Search");
  return pageTitle(`“${t.length > 60 ? `${t.slice(0, 59)}…` : t}”`, "Search");
}

/** A movie / show page: tab title plus a link preview (overview, backdrop or poster from TMDB). */
export function titleMetadata(t: { name: string; date: string | null; overview: string | null; backdropPath: string | null; posterPath: string | null } | null): Metadata {
  if (!t) return { title: BRAND };
  const title = titleWithYear(t.name, t.date);
  const description = t.overview ? (t.overview.length > 200 ? `${t.overview.slice(0, 199).trimEnd()}…` : t.overview) : undefined;
  const image = t.backdropPath ? `https://image.tmdb.org/t/p/w780${t.backdropPath}` : t.posterPath ? `https://image.tmdb.org/t/p/w500${t.posterPath}` : null;
  return {
    title: pageTitle(title),
    description,
    openGraph: { title, description, siteName: BRAND, type: "website", ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image && t.backdropPath ? "summary_large_image" : "summary", title, description, ...(image ? { images: [image] } : {}) },
  };
}

/**
 * A smart list's page: the tab title is for the person looking (the list's name when they may open it), the link preview is what a signed-out
 * crawler may see (only a list anyone can open has a name there; everything else is the generic card). Never indexed.
 */
export function smartListMetadata(tabName: string | null, preview: { name: string; ownerName: string; summary: string } | null): Metadata {
  const og = preview
    ? { title: preview.name, description: `${preview.summary} · a smart list by ${preview.ownerName} on Matinee` }
    : { title: "A smart list on Matinee", description: "Saved filters for movies and shows that keep count of what’s new." };
  return {
    title: tabName ? pageTitle(tabName, "Smart list") : pageTitle("Smart list"),
    robots: { index: false, follow: false },
    openGraph: { ...og, siteName: BRAND, type: "website" },
    twitter: { card: "summary", ...og },
  };
}

/** First value of a search param. */
export const firstParam = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
