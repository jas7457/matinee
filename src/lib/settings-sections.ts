/**
 * Settings is split into pages (`/settings/<slug>`, the iOS Settings pattern). One list drives the desktop sidebar, the phone list at
 * `/settings`, the page titles and the guard tests. Pure (no I/O).
 */
export const SETTINGS_SECTIONS = [
  { slug: "account", title: "Account", blurb: "Name, username and photo" },
  { slug: "browsing", title: "Browsing", blurb: "Services, language, years and score trust" },
  { slug: "home", title: "Home", blurb: "The “For you” carousel" },
  { slug: "notifications", title: "Notifications", blurb: "Push and in-app alerts" },
  { slug: "privacy", title: "Privacy & safety", blurb: "Who sees what, blocked and muted" },
] as const;

export type SettingsSlug = (typeof SETTINGS_SECTIONS)[number]["slug"];

export const settingsHref = (slug: SettingsSlug) => `/settings/${slug}` as const;

export const isSettingsSlug = (s: string): s is SettingsSlug => SETTINGS_SECTIONS.some((x) => x.slug === s);

/** The section a pathname is in: `/settings` is Account on desktop (the phone shows the list), `/settings/<slug>` that page, anything else null. */
export function sectionOfPath(pathname: string): SettingsSlug | null {
  const m = /^\/settings(?:\/([^/]+))?\/?$/.exec(pathname);
  if (!m) return null;
  if (!m[1]) return "account";
  return isSettingsSlug(m[1]) ? m[1] : null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The one-line status under a row of the phone list. Inputs are small facts the list page already holds. */
export type SettingsStatusInput = {
  /** null when the lookup failed: the row shows a plain label instead of taking the list down. */
  handle: string | null;
  services: number;
  homeOn: number;
  homeTotal: number;
  carousel: boolean;
  /** Global push switch on and at least one registered device (any device, not necessarily this one). */
  pushOn: boolean;
  shelvesVisibility: "private" | "friends" | "public" | null;
};

const VIS_LABEL = { private: "Only me", friends: "Friends", public: "Everyone" } as const;

export function settingsStatus(s: SettingsStatusInput): Record<SettingsSlug, string> {
  return {
    account: s.handle ? `@${s.handle}` : "Name, @username, photo",
    browsing: s.services ? plural(s.services, "service") : "All services",
    home: !s.carousel ? "Carousel off" : s.homeOn === s.homeTotal ? "All sections on" : s.homeOn === 0 ? "All sections off" : `${s.homeOn} of ${s.homeTotal} sections on`,
    notifications: s.pushOn ? "Push on" : "Push off",
    privacy: s.shelvesVisibility ? `Shelves · ${VIS_LABEL[s.shelvesVisibility]}` : "Shelves, friends, blocked",
  };
}
