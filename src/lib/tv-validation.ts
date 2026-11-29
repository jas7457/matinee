/** Validation of everything the TV tracking actions accept (zod; unknown keys such as a smuggled `userId` are dropped). No I/O. */
import { z } from "zod";
import { NOTIFICATION_TYPES } from "./notification-types";
import { reviewText, visibility } from "./validation";

const showId = z.number().int().min(1).max(99_999_999);
const season = z.number().int().min(0).max(999);
const episode = z.number().int().min(0).max(99_999);

/** `includeEarlier`: also mark every earlier aired episode (the "mark earlier ones too?" prompt); ignored when unmarking. */
export const markEpisodeInput = z.object({ showId, season, episode, watched: z.boolean(), includeEarlier: z.boolean().default(false) });
export const markSeasonInput = z.object({ showId, season, watched: z.boolean() });
/** Quarter stars 1..20, or null to clear. */
export const rateSeasonInput = z.object({ showId, season: season.min(1), rating: z.number().int().min(1).max(20).nullable() });
/** `mode` null = back to the shelf's default. Only shows have per-title modes. */
export const setTitleNotifyInput = z.object({ mediaType: z.literal("tv"), tmdbId: showId, mode: z.enum(["all", "seasons", "off"]).nullable() });
export const setNotificationPrefInput = z.object({ type: z.enum(NOTIFICATION_TYPES as [string, ...string[]]), enabled: z.boolean() });
/** Settings → Notifications: a type's Push channel (In-app is `setNotificationPrefInput`) and the global push switch. */
export const setPushPrefInput = z.object({ type: z.enum(NOTIFICATION_TYPES as [string, ...string[]]), enabled: z.boolean() });
export const setGlobalPushInput = z.object({ enabled: z.boolean() });
export const upNextInput = z.object({ limit: z.number().int().min(1).max(50).default(20) });
/** "Also clear your episode progress, episode ratings and reviews?" when removing a show from the shelves. */
export const clearShowProgressInput = z.object({ showId });
/** The public read of one season's episodes (the Seasons section opens a season). */
export const loadSeasonInput = z.object({ showId, season });

/* Ratings and reviews of episodes and seasons. `visibility` omitted = keep the review's own, else the user's default (`default_review_visibility`). */
const rating = z.number().int().min(1).max(20).nullable();
export const rateEpisodeInput = z.object({ showId, season, episode, rating });
/** Empty `text` (after cleaning) deletes the review. */
export const reviewEpisodeInput = z.object({ showId, season, episode, text: reviewText, visibility: visibility.optional() });
export const reviewSeasonInput = z.object({ showId, season: season.min(1), text: reviewText, visibility: visibility.optional() });
/** `episode` omitted = the season's own reviews. */
export const loadReviewsInput = z.object({ showId, season, episode: episode.optional() });
export const REVIEW_KINDS = ["all", "movie", "tv", "season", "episode"] as const;
export const reviewListInput = z.object({ kind: z.enum(REVIEW_KINDS).default("all"), page: z.number().int().min(1).max(50).default(1) });
