/**
 * Validation and sanitizing of everything a user can type or send (shared by server actions and tests; no I/O).
 * Rules: validate on the server with these schemas (never trust the client), store plain text, trim, Unicode NFC,
 * strip control and direction-override characters. Text is only ever rendered through React (escaped), never as HTML.
 */
import { z } from "zod";
import { isShelfFor, SHELVES } from "./shelves";

import { LIMITS } from "./limits";
export { fmtStars, LIMITS } from "./limits";

// C0/C1 controls except \t \n (handled separately), zero-width and bidi overrides (spoofing: "evil\u202Efdp.exe").
// U+200D (zero-width joiner) stays: emoji sequences need it.
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const INVISIBLES = /[\u00AD\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

function base(s: string): string {
  const wellFormed = typeof s.toWellFormed === "function" ? s.toWellFormed() : s;
  return wellFormed.normalize("NFC").replace(/[\u2028\u2029]/g, "\n").replace(INVISIBLES, "").replace(/\r\n?/g, "\n");
}

/** One line: names and handles. Newlines and tabs become spaces, runs of whitespace collapse. */
export function cleanLine(s: string): string {
  return base(s).replace(CONTROLS, "").replace(/\s+/g, " ").trim();
}

/** Several lines: reviews. Keeps line breaks (rendered with `white-space: pre-wrap`), at most one blank line in a row. */
export function cleanMultiline(s: string): string {
  return base(s)
    .replace(CONTROLS, "")
    .replace(/\t/g, "  ")
    .split("\n")
    .map((l) => l.replace(/[ \u00A0]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const tmdbId = z.number().int().min(1).max(99_999_999);
export const shelf = z.enum(SHELVES);
/** Movies and TV shows (the column and the unique key of `user_titles` / `list_items` carry it). Omitted = movie. */
export const MEDIA_TYPES = ["movie", "tv"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];
export const mediaType = z.enum(MEDIA_TYPES).default("movie");
/** Quarter stars: 1..20 = 0.25..5. */
export const quarters = z.number().int().min(1).max(20);
export const visibility = z.enum(["private", "friends", "public"]);

export const displayName = z
  .string()
  .max(LIMITS.rawText)
  .transform(cleanLine)
  .pipe(z.string().min(1, "Enter a name").max(LIMITS.displayName, `At most ${LIMITS.displayName} characters`));

export const RESERVED_HANDLES = new Set([
  "admin", "administrator", "root", "support", "help", "staff", "moderator", "mod", "system", "official", "security", "abuse",
  "matinee", "api", "auth", "oauth", "sign_in", "signin", "sign_up", "signup", "signout", "sign_out", "login", "logout",
  "settings", "account", "profile", "me", "you", "user", "users", "notifications", "library", "watchlist", "movie", "movies",
  "tv", "show", "shows", "person", "people", "search", "theaters", "theatres", "home", "about", "privacy", "terms", "friends",
  "feed", "activity", "null", "undefined", "anonymous", "everyone", "all", "new", "edit", "delete", "static", "public",
]);

export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
export const HANDLE_HINT = "3–20 characters: a–z, 0–9 and _";
/** A handle's shape only (lowercased, a leading @ ignored). Reserved words are checked separately: see `handle` and src/lib/profile.ts. */
export const handleShape = z
  .string()
  .max(100)
  .transform((s) => cleanLine(s).toLowerCase().replace(/^@/, ""))
  .pipe(z.string().regex(HANDLE_RE, HANDLE_HINT));
export const handle = handleShape.refine((h) => !RESERVED_HANDLES.has(h), "That username is reserved");

/** A handle used to LOOK SOMEONE UP (friend actions, profile URLs): same shape as a handle, but reserved words are fine (they just won't exist). */
export const handleRef = z
  .string()
  .max(100)
  .transform((s) => cleanLine(s).toLowerCase().replace(/^@/, ""))
  .pipe(z.string().regex(HANDLE_RE));

/** People search: at least 2 characters after cleaning, a leading @ ignored. */
export const peopleQuery = z
  .string()
  .max(200)
  .transform((s) => cleanLine(s).replace(/^@/, ""))
  .pipe(z.string().min(2, "Type at least 2 characters").max(50));

/** /welcome after sign-up: pick a display name and a username. */
export const welcomeInput = z.object({ name: displayName, handle: handleShape });

export const handleInput = z.object({ handle: handleRef });
export const respondInput = z.object({ handle: handleRef, accept: z.boolean() });
export const activityPage = z.number().int().min(1).max(50);

export const reviewText = z
  .string()
  .max(LIMITS.rawText)
  .transform(cleanMultiline)
  .pipe(z.string().max(LIMITS.review, `At most ${LIMITS.review} characters`));

const SERVICE_KEY = /^[a-z0-9][a-z0-9_-]{0,60}$/;
const LANG = /^[a-z]{2,3}$/;

export const settingsInput = z.object({
  name: displayName.optional(),
  /** Reserved words are refused in src/lib/profile.ts (unless it's already the user's own handle). */
  handle: handleShape.optional(),
  /** Every field is optional: each Settings page saves only its own, and an omitted one is left as it is. */
  services: z.array(z.string().regex(SERVICE_KEY)).max(100).transform((a) => [...new Set(a)]).optional(),
  /** [] = any language. */
  languages: z.array(z.string().regex(LANG)).max(40).transform((a) => [...new Set(a)]).optional(),
  /** Default "Released": "all", "this-year", "last-5" or a range "2000-2010" / "2015" / "2018-" (parseReleased in movie-filters.ts). Omitted = unchanged. */
  released: z.string().regex(/^(all|this-year|last-5|\d{4}|\d{4}-\d{0,4}|-\d{4})$/, "Pick a range of years").optional(),
  minCritics: z.number().int().min(0).max(100_000).optional(),
  minAudience: z.number().int().min(0).max(10_000_000).optional(),
  minVotes: z.number().int().min(0).max(10_000_000).optional(),
  /** Spoiler-free browsing ("Hide ratings and reviews", Settings → Browsing). Omitted = unchanged. */
  hideRatings: z.boolean().optional(),
  /** Who may see my shelves and ratings. Omitted = unchanged. */
  shelvesVisibility: visibility.optional(),
  /** Who may see my friends list. Omitted = unchanged. */
  friendsVisibility: visibility.optional(),
  /** Visibility a new review of mine starts with. Omitted = unchanged. */
  defaultReviewVisibility: visibility.optional(),
});
export type SettingsInput = z.input<typeof settingsInput>;

export const setStatusInput = z.object({ tmdbId, mediaType, status: shelf }).refine((v) => isShelfFor(v.mediaType, v.status), { message: "Movies can’t be on that shelf.", path: ["status"] });
/** `onlyIfBare` (the one-tap toggle): delete only a row that has no rating and no review; otherwise change nothing and say so. */
export const removeInput = z.object({ tmdbId, mediaType, onlyIfBare: z.boolean().default(false) });
/** Mark / unmark "Not interested" (src/lib/not-interested.ts). */
export const notInterestedInput = z.object({ tmdbId, mediaType });
export const rateInput = z.object({ tmdbId, mediaType, rating: quarters.nullable() });
export const reviewInput = z.object({ tmdbId, mediaType, text: reviewText, visibility: visibility.default("friends") });
