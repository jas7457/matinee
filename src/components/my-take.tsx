"use client";

import { useEffect, useRef, useState } from "react";
import { fmtShort } from "@/lib/format";
import { LIMITS, fmtStars } from "@/lib/limits";
import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { Sheet, usePhone } from "./sheet";
import { StarInput } from "./star-rating";
import { type ReviewVisibility, useTitles } from "./titles-provider";

const VIS_LABEL: Record<ReviewVisibility, string> = { friends: "Friends", private: "Only me", public: "Everyone" };
const day = (iso: string | null | undefined) => (iso ? fmtShort(iso.slice(0, 10)) : "");

/**
 * "Your rating" (quarter stars) and "Your review" on the movie page. Always shown: signed out, using it sends you to sign-in
 * and back. The review is plain text, shown with `white-space: pre-wrap` through React's normal escaping (never as HTML).
 */
export function MyTake({ tmdbId: id, media = "movie", friendsAverage, defaultVisibility = "friends" }: { tmdbId: number; media?: MediaType; friendsAverage?: { stars: number; count: number } | null; defaultVisibility?: ReviewVisibility }) {
  const t = useTitles();
  // The browser keys a TV show by the negative of its id (see title-key.ts).
  const tmdbId = titleKey(media, id);
  const cur = t?.get(tmdbId);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [vis, setVis] = useState<ReviewVisibility>("friends");
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const phone = usePhone();
  const formId = `review-form-${tmdbId}`;

  const startEdit = () => {
    if (!t) return;
    if (!t.signedIn) return t.signInFor(`review.0.${tmdbId}`);
    setText(cur?.review ?? "");
    setVis(cur?.reviewVisibility ?? defaultVisibility);
    setEditing(true);
  };
  // Back from sign-in after clicking "Write a review".
  const requested = t?.openReviewFor === tmdbId;
  const [opened, setOpened] = useState(false);
  if (requested && !opened) {
    setOpened(true);
    setText("");
    setVis(defaultVisibility);
    setEditing(true);
  }
  useEffect(() => {
    if (editing) area.current?.focus();
  }, [editing]);

  if (!t) return null;
  const rating = cur?.rating ?? null;
  const review = cur?.review ?? null;

  return (
    <section aria-label="Your rating and review" className="max-w-[640px]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-[15px] font-semibold text-[var(--heading)]">Your rating</h2>
        <StarInput value={rating} onChange={(q) => t.rate(tmdbId, q)} size={28} />
        <span className="num min-w-[3ch] text-[17px] font-semibold tabular-nums">{rating ? fmtStars(rating) : ""}</span>
        {friendsAverage && (
          <span className="text-[13px] text-fg-3" title={`Average of ${friendsAverage.count} friends’ ratings`}>
            Friends’ average <b className="num font-semibold text-fg-2">{friendsAverage.stars}★</b>
          </span>
        )}
        {rating !== null && (
          <button type="button" onClick={() => t.rate(tmdbId, null)} className="text-[13px] text-fg-3 underline decoration-line-3 underline-offset-[3px] hover:text-fg">
            Clear
          </button>
        )}
      </div>
      {!cur && <p className="mt-1.5 text-[13px] text-fg-3">Rating {media === "tv" ? "a show" : "a movie"} adds it to Watched.</p>}

      <div className="mt-5">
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
        ) : review ? (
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
        ) : (
          <button type="button" onClick={startEdit} className="hit press btn btn-text -ml-1 h-9 text-[15px]">
            Write a review
          </button>
        )}
      </div>
    </section>
  );
}
