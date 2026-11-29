/** Validation of everything a user sends about lists (shared by server code and tests; no I/O). Plain text only, see validation.ts. */
import { z } from "zod";
import { LIMITS } from "./limits";
import { cleanLine, cleanMultiline, handleRef, MEDIA_TYPES, mediaType, tmdbId } from "./validation";

export const LIST_LIMITS = { name: 80, description: 1000, note: 500, listsPerUser: 100, itemsPerList: 1000, collaborators: 50, invites: 50, inviteBatch: 25, addBatch: 25 } as const;

/** Public id in URLs: 10 characters of base32 (a–z, 2–7). */
export const SLUG_RE = /^[a-z2-7]{10}$/;
export const slug = z.string().max(40).regex(SLUG_RE, "That list doesn’t exist.");
/** The share token: URL-safe base64, never shown to people who can't use it. Optional everywhere. */
export const shareToken = z.string().max(80).regex(/^[A-Za-z0-9_-]{16,64}$/).optional();

export const listName = z
  .string()
  .max(LIMITS.rawText)
  .transform(cleanLine)
  .pipe(z.string().min(1, "Give the list a name").max(LIST_LIMITS.name, `At most ${LIST_LIMITS.name} characters`));
export const listDescription = z
  .string()
  .max(LIMITS.rawText)
  .transform(cleanMultiline)
  .pipe(z.string().max(LIST_LIMITS.description, `At most ${LIST_LIMITS.description} characters`));
export const itemNote = z
  .string()
  .max(LIMITS.rawText)
  .transform(cleanMultiline)
  .pipe(z.string().max(LIST_LIMITS.note, `At most ${LIST_LIMITS.note} characters`));
export const listVisibility = z.enum(["private", "invited", "link", "friends", "public"]);

export const createListInput = z.object({
  name: listName,
  description: listDescription.default(""),
  ranked: z.boolean().default(false),
  visibility: listVisibility.default("private"),
  collaborative: z.boolean().default(false),
});
export const updateListInput = z.object({
  slug,
  name: listName.optional(),
  description: listDescription.optional(),
  ranked: z.boolean().optional(),
  visibility: listVisibility.optional(),
  collaborative: z.boolean().optional(),
  /** A movie or show on the list whose backdrop is the cover (`coverMediaType`, default movie); null = the automatic collage. */
  coverMovieId: tmdbId.nullable().optional(),
  coverMediaType: z.enum(MEDIA_TYPES).optional(),
});
export const slugInput = z.object({ slug });
export const joinInput = z.object({ slug, token: z.string().max(80).regex(/^[A-Za-z0-9_-]{16,64}$/, "That link doesn’t work any more.") });
export const addItemsInput = z.object({ slug, tmdbIds: z.array(tmdbId).min(1).max(LIST_LIMITS.addBatch).transform((a) => [...new Set(a)]), note: itemNote.optional(), token: shareToken, mediaType });
export const removeItemInput = z.object({ slug, tmdbId, mediaType });
export const noteInput = z.object({ slug, tmdbId, mediaType, note: itemNote });
export const moveItemInput = z.object({ slug, tmdbId, mediaType, to: z.number().int().min(0).max(LIST_LIMITS.itemsPerList) });
export const collaboratorInput = z.object({ slug, handle: handleRef });
export const duplicateInput = z.object({ slug, token: shareToken });
export const pickerInput = z.object({ tmdbId, mediaType });
/** Owner invites friends (by @handle) to a "Specific friends" list. */
export const inviteInput = z.object({ slug, handles: z.array(handleRef).min(1).max(LIST_LIMITS.inviteBatch).transform((a) => [...new Set(a)]) });
/** The invite picker: a page of the owner's friends, optionally searched by part of a name or @handle. */
export const inviteCandidatesInput = z.object({
  slug,
  q: z.string().max(LIMITS.rawText).transform(cleanLine).pipe(z.string().max(60)).optional().transform((x) => x || undefined),
  offset: z.number().int().min(0).max(5000).default(0),
});
