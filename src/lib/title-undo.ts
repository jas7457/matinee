import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { userTitles } from "@/db/schema";
import { LIMITS } from "./limits";
import { isShelfFor } from "./shelves";
import { mediaType as mediaTypeSchema } from "./validation";

/**
 * The Undo token of a removed shelf row. Removing a title deletes its `user_titles` row (rating, review and all); the toast's Undo has to put
 * back exactly that row. The server keeps no copy (no table): it hands the row to the browser inside a token signed with the server secret
 * (HMAC-SHA256, with a key derived from the secret for this purpose only, over a version + the user id + the row + the time), and only a valid, fresh token for the SAME user restores anything. So the browser can't
 * invent values (dates, notified flag, another user's row); it can only give back what the server took. Pure, no I/O: the secret is passed in.
 */
export const UNDO_TTL_MS = 15 * 60 * 1000;
/**
 * Longest token we accept. A review is ≤ 5,000 characters; the token is base64url of the JSON, and a CJK character is 3 bytes in UTF-8 (4 bytes for an
 * emoji), so a full 5,000-character review is about 20,000 characters of token (27,000 with emoji) plus the row's other fields.
 */
export const UNDO_TOKEN_MAX = 32_768;
const TOKEN_VERSION = 1;

type Row = typeof userTitles.$inferSelect;

const iso = z.string().datetime().nullable();
const snapshot = z
  .object({
    mediaType: mediaTypeSchema,
    tmdbId: z.number().int().positive(),
    status: z.enum(["want_to_watch", "watching", "watched", "stopped"]),
    addedAt: z.string().datetime(),
    statusChangedAt: z.string().datetime(),
    watchedAt: iso,
    availableAtAdd: z.boolean(),
    notifiedAt: iso,
    rating: z.number().int().min(1).max(20).nullable(),
    ratedAt: iso,
    review: z.string().min(1).max(LIMITS.review).nullable(),
    reviewVisibility: z.enum(["private", "friends", "public"]),
    reviewCreatedAt: iso,
    reviewUpdatedAt: iso,
    createdAt: z.string().datetime(),
  })
  .refine((v) => isShelfFor(v.mediaType, v.status));

/** A key used for nothing else: the raw server secret also signs sessions, so the token's MAC key is derived from it for this one purpose. */
const key = (secret: string) => createHmac("sha256", secret).update("matinee/title-undo/v1").digest();
const sign = (secret: string, payload: string) => createHmac("sha256", key(secret)).update(payload).digest("base64url");
const d = (v: Date | null) => (v ? v.toISOString() : null);

export function signRemovedTitle(secret: string, userId: string, row: Row, now = new Date()): string {
  const body = {
    mediaType: row.mediaType,
    tmdbId: row.tmdbId,
    status: row.status,
    addedAt: d(row.addedAt),
    statusChangedAt: d(row.statusChangedAt),
    watchedAt: d(row.watchedAt),
    availableAtAdd: row.availableAtAdd,
    notifiedAt: d(row.notifiedAt),
    rating: row.rating,
    ratedAt: d(row.ratedAt),
    review: row.review,
    reviewVisibility: row.reviewVisibility,
    reviewCreatedAt: d(row.reviewCreatedAt),
    reviewUpdatedAt: d(row.reviewUpdatedAt),
    createdAt: d(row.createdAt),
  };
  const payload = Buffer.from(JSON.stringify({ v: TOKEN_VERSION, u: userId, t: now.getTime(), b: body })).toString("base64url");
  return `${payload}.${sign(secret, payload)}`;
}

/** The row to re-insert, or null for a token that is forged, for another user, expired or malformed. */
export function verifyRemovedTitle(secret: string, userId: string, token: unknown, now = new Date()): typeof userTitles.$inferInsert | null {
  if (typeof token !== "string" || token.length > UNDO_TOKEN_MAX) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, mac] = parts;
  if (!payload || !mac) return null;
  const want = Buffer.from(sign(secret, payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const parsed = z.object({ v: z.literal(TOKEN_VERSION), u: z.string(), t: z.number(), b: snapshot }).safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    if (!parsed.success || parsed.data.u !== userId) return null;
    const age = now.getTime() - parsed.data.t;
    if (age < -60_000 || age > UNDO_TTL_MS) return null;
    const b = parsed.data.b;
    const dt = (v: string | null) => (v ? new Date(v) : null);
    return {
      userId,
      mediaType: b.mediaType,
      tmdbId: b.tmdbId,
      status: b.status,
      addedAt: new Date(b.addedAt),
      statusChangedAt: new Date(b.statusChangedAt),
      watchedAt: dt(b.watchedAt),
      availableAtAdd: b.availableAtAdd,
      notifiedAt: dt(b.notifiedAt),
      rating: b.rating,
      ratedAt: dt(b.ratedAt),
      review: b.review,
      reviewVisibility: b.reviewVisibility,
      reviewCreatedAt: dt(b.reviewCreatedAt),
      reviewUpdatedAt: dt(b.reviewUpdatedAt),
      createdAt: new Date(b.createdAt),
    };
  } catch {
    return null;
  }
}
