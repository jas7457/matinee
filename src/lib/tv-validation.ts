/** Validation of everything the TV tracking actions accept (zod; unknown keys such as a smuggled `userId` are dropped). No I/O. */
import { z } from "zod";
import { NOTIFICATION_TYPES } from "./notification-types";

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
export const upNextInput = z.object({ limit: z.number().int().min(1).max(50).default(20) });
/** "Also clear your episode progress?" when removing a show from the shelves. */
export const clearShowProgressInput = z.object({ showId });
/** The public read of one season's episodes (the Seasons section opens a season). */
export const loadSeasonInput = z.object({ showId, season });
