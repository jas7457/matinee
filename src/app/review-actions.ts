"use server";

import { headers } from "next/headers";
import { z, ZodError } from "zod";
import { db } from "@/db";
import { findVisiblePerson } from "@/lib/friends";
import { loadHideRatings } from "@/lib/hide-ratings-load";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { toRow, type ReviewRowData } from "@/lib/review-rows";
import { getSessionUser } from "@/lib/session";
import { getMyReviews, getVisibleReviewsForUser } from "@/lib/tv-reviews";
import { reviewListInput } from "@/lib/tv-validation";
import { handleRef } from "@/lib/validation";

/** Review-list reads: at most this many per minute per IP (best effort per server instance; they are cheap indexed reads). */
const reads = createLimiter(120, 60_000);

const input = reviewListInput.extend({ /** Whose reviews: omitted = my own. */ handle: handleRef.optional() });

/**
 * "Show more" of a review list (Library → My reviews, a profile's Reviews tab): { kind, page, handle? } → the next page. The viewer is
 * ALWAYS the session user; no handle (or my own) = everything I wrote; someone else's = only what I may read of theirs
 * (`getVisibleReviewsForUser`: visibility, blocks, ratings per their settings). Signed out: nothing. Never ids or emails.
 */
export async function loadReviewsPageAction(raw: unknown): Promise<{ ok: true; items: ReviewRowData[]; hasMore: boolean } | { ok: false; error: string }> {
  try {
    const i = input.parse(raw ?? {});
    if (!reads.hit(clientIp(await headers()))) return { ok: false, error: "Too many requests. Please wait a bit and try again." };
    const me = await getSessionUser();
    if (!me) return { ok: false, error: "Sign in to see reviews." };
    const opts = { kind: i.kind, page: i.page };
    if (i.handle === undefined) {
      const r = await getMyReviews(db, me.id, opts);
      return { ok: true, items: r.items.map(toRow), hasMore: r.hasMore };
    }
    const person = await findVisiblePerson(db, me.id, i.handle);
    if (!person) return { ok: false, error: "We couldn’t find that person." };
    // Spoiler-free: somebody else's reviews are not sent (the profile shows a quiet line instead); my own stay.
    if (person.id !== me.id && (await loadHideRatings(db, me.id).catch(() => true))) return { ok: true, items: [], hasMore: false };
    const r = person.id === me.id ? await getMyReviews(db, me.id, opts) : await getVisibleReviewsForUser(db, me.id, person.id, opts);
    return { ok: true, items: r.items.map(toRow), hasMore: r.hasMore };
  } catch (e) {
    if (e instanceof ZodError || e instanceof z.ZodError) return { ok: false, error: "That doesn’t look right." };
    console.error("loadReviewsPageAction failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "Couldn’t load the reviews. Please try again." };
  }
}
