"use client";

import { useEffect, useRef, useState } from "react";
import { fmtShort } from "@/lib/format";
import { LIMITS, fmtStars } from "@/lib/limits";
import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { Sheet, usePhone } from "./sheet";
import { Close } from "./icons";
import { StarInput } from "./star-rating";
import { type ReviewVisibility, useTitles } from "./titles-provider";

const VIS_LABEL: Record<ReviewVisibility, string> = { friends: "Friends", private: "Only me", public: "Everyone" };
const day = (iso: string | null | undefined) => (iso ? fmtShort(iso.slice(0, 10)) : "");

/** The hint about what rating does for a title that isn't on a shelf yet: a tooltip on the stars (hover, keyboard focus, tap), never a visible line. */
export const ratingHint = (media: MediaType) => `Rating ${media === "tv" ? "a show" : "a movie"} adds it to Watched`;

const LINK = "hit press text-[14px] text-fg-2 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg [text-shadow:0_1px_10px_rgb(0_0_0/0.7)]";

/**
 * "Your rating" as one compact line right under the scores: label, five stars (quarter precision, see `StarInput`), the number and a
 * clear (x) once rated, then a small "Write a review" link ("Edit review" when there is one; it opens the editor in `MyReview`).
 * Always shown: signed out, using it sends you to sign-in and back. The "adds it to Watched" hint is the stars' tooltip (the app's
 * shared one, see `ScoreTips`) and their accessible description. Friends' average stays on the line from 701px (phones have it under Friends).
 */
export function MyRating({ tmdbId: id, media = "movie", friendsAverage }: { tmdbId: number; media?: MediaType; friendsAverage?: { stars: number; count: number } | null }) {
  const t = useTitles();
  const tmdbId = titleKey(media, id);
  const cur = t?.get(tmdbId);
  if (!t) return null;
  const rating = cur?.rating ?? null;
  const hint = cur ? null : ratingHint(media);
  const hintId = `rating-hint-${tmdbId}`;
  return (
    <div role="group" aria-label="Your rating" className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-0.5 max-[700px]:mt-3">
      <span className="text-[14px] font-medium text-fg-2 [text-shadow:0_1px_10px_rgb(0_0_0/0.7)]">Your rating</span>
      <span className="inline-flex [filter:drop-shadow(0_1px_6px_rgb(0_0_0/0.55))]" {...(hint ? { "data-tip-name": hint } : {})}>
        <StarInput value={rating} onChange={(q) => t.rate(tmdbId, q)} size={20} className="hit" describedBy={hint ? hintId : undefined} />
        {hint && (
          <span id={hintId} className="sr-only">
            {hint}
          </span>
        )}
      </span>
      {rating !== null && <span className="num -ml-1 text-[14px] font-semibold tabular-nums">{fmtStars(rating)}</span>}
      {rating !== null && (
        <button type="button" aria-label="Clear your rating" title="Clear your rating" onClick={() => t.rate(tmdbId, null)} className="hit press -ml-1.5 grid size-6 place-items-center rounded-full text-fg-3 transition-colors hover:text-fg">
          <Close className="size-3.5" />
        </button>
      )}
      <span className="whitespace-nowrap">
        <span aria-hidden className="mr-2.5 text-fg-3">
          ·
        </span>
        <button type="button" onClick={() => t.requestReview(tmdbId)} className={LINK}>
          {cur?.review ? "Edit review" : "Write a review"}
        </button>
      </span>
      {friendsAverage && (
        <span className="text-[13px] text-fg-3 max-[700px]:hidden" title={`Average of ${friendsAverage.count} friends’ ratings`}>
          Friends’ average <b className="num font-semibold text-fg-2">{friendsAverage.stars}★</b>
        </span>
      )}
    </div>
  );
}

/**
 * "Your review": the editor (inline; a bottom sheet on a phone) and, once written, the review itself. Opened by "Write a review" /
 * "Edit review" in the rating row (`MyRating`, through the titles provider's review request) or by Edit here. Shows nothing otherwise.
 * The review is plain text, shown with `white-space: pre-wrap` through React's normal escaping (never as HTML).
 */
export function MyReview({ tmdbId: id, media = "movie", defaultVisibility = "friends" }: { tmdbId: number; media?: MediaType; defaultVisibility?: ReviewVisibility }) {
  const t = useTitles();
  // The browser keys a TV show by the negative of its id (see title-key.ts).
  const tmdbId = titleKey(media, id);
  const cur = t?.get(tmdbId);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [vis, setVis] = useState<ReviewVisibility>("friends");
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLElement>(null);
  const phone = usePhone();
  const formId = `review-form-${tmdbId}`;

  // "Write a review" / "Edit review" in the rating row, or back from sign-in: open the editor (every click is a new request).
  const req = t?.reviewRequest;
  const [seen, setSeen] = useState<number | null>(null);
  if (req && req.id === tmdbId && req.n !== seen) {
    setSeen(req.n);
    setText(cur?.review ?? "");
    setVis(cur?.reviewVisibility ?? defaultVisibility);
    setEditing(true);
  }
  useEffect(() => {
    if (!editing) return;
    area.current?.focus({ preventScroll: true });
    // Inline editor (not the phone sheet): bring it (and its Save button) into view; the request came from the row above.
    if (!phone) root.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [editing, phone]);

  if (!t) return null;
  const review = cur?.review ?? null;
  if (!editing && !review) return null;

  const startEdit = () => {
    if (!t.signedIn) return t.signInFor(`review.0.${tmdbId}`);
    setText(cur?.review ?? "");
    setVis(cur?.reviewVisibility ?? defaultVisibility);
    setEditing(true);
  };

  return (
    <section ref={root} aria-label="Your review" className="max-w-[640px] scroll-mt-24">
      <div>
        {editing ? (
          (() => {
            const form = (
              <form
                id={formId}
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSaving(true);
                  const ok = await t.review(tmdbId, text, vis);
                  setSaving(false);
                  if (ok) setEditing(false);
                }}
              >
                {!phone && (
                  <label className="mb-2 block text-[15px] font-semibold text-[var(--heading)]" htmlFor={`review-${tmdbId}`}>
                    Your review
                  </label>
                )}
                <textarea
                  id={`review-${tmdbId}`}
                  ref={area}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={LIMITS.review}
                  rows={phone ? 8 : 6}
                  aria-label="Your review"
                  placeholder="What did you think? Plain text only."
                  className="w-full resize-y rounded-2xl border border-line-2 bg-bg/80 px-4 py-3 text-[15px] leading-relaxed text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
                />
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {!phone && (
                    <>
                      <button type="submit" disabled={saving || !text.trim()} className="btn btn-primary h-10 px-5 text-sm disabled:opacity-50">
                        {saving ? "Saving…" : "Save review"}
                      </button>
                      <button type="button" onClick={() => setEditing(false)} className="btn btn-text h-10 text-sm">
                        Cancel
                      </button>
                    </>
                  )}
                  <label className="ml-auto flex items-center gap-2 text-[13px] text-fg-3 max-[700px]:ml-0 max-[700px]:flex-1">
                    Who can read it
                    <select value={vis} onChange={(e) => setVis(e.target.value as ReviewVisibility)} className="h-8 rounded-lg border border-line-2 bg-s1 px-2 text-[13px] text-fg max-[700px]:ml-auto max-[700px]:h-11">
                      {(Object.keys(VIS_LABEL) as ReviewVisibility[]).map((v) => (
                        <option key={v} value={v}>
                          {VIS_LABEL[v]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="num text-[12px] text-fg-3">
                    {text.length}/{LIMITS.review}
                  </span>
                </div>
              </form>
            );
            // Phone: the editor is a bottom sheet (the keyboard never covers the field; Save sits above it).
            return phone ? (
              <Sheet
                label="Your review"
                title="Your review"
                onClose={() => setEditing(false)}
                bodyClassName="px-[18px] pb-3"
                footer={
                  <button type="submit" form={formId} disabled={saving || !text.trim()} className="btn btn-primary h-12 w-full text-base disabled:opacity-50">
                    {saving ? "Saving…" : "Save review"}
                  </button>
                }
              >
                {form}
              </Sheet>
            ) : (
              form
            );
          })()
        ) : (
          <div>
            <h2 className="mb-2 text-[15px] font-semibold text-[var(--heading)]">Your review</h2>
            {/* Text only: React escapes it; line breaks come from CSS. */}
            <p className="whitespace-pre-wrap break-words text-[16px] leading-[1.6] text-fg/90">{review}</p>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-3 text-[13px] text-fg-3">
              <span>
                {day(cur?.reviewCreatedAt)}
                {cur?.reviewUpdatedAt && cur.reviewUpdatedAt !== cur.reviewCreatedAt && day(cur.reviewUpdatedAt) !== day(cur.reviewCreatedAt) ? ` · edited ${day(cur.reviewUpdatedAt)}` : ""}
                {` · ${VIS_LABEL[cur?.reviewVisibility ?? "friends"]} can read it`}
              </span>
              <button type="button" onClick={startEdit} className="underline decoration-line-3 underline-offset-[3px] hover:text-fg">
                Edit
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Delete your review?")) void t.review(tmdbId, "", "friends");
                }}
                className="underline decoration-line-3 underline-offset-[3px] hover:text-fg"
              >
                Delete
              </button>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
