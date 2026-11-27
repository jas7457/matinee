"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { loadReviewsAction } from "@/app/tv-actions";
import { fmtStars, LIMITS } from "@/lib/limits";
import type { ReviewCard } from "@/lib/tv-reviews";
import type { ReviewVisibility } from "@/lib/tv-ui";
import { Avatar } from "../account/account-menu";
import { ago } from "../social/activity-list";
import { StarInput } from "../star-rating";

const VIS_LABEL: Record<ReviewVisibility, string> = { friends: "Friends", private: "Only me", public: "Everyone" };

/**
 * The inline editor + reader under a season or an episode: your rating (episodes; seasons keep their stars in the row), your review
 * (plain text, "Who can read it"), and what the people you may read wrote about it (friends' and public reviews, loaded when this opens).
 * Reviews are shown as React text with `white-space: pre-wrap`, never as HTML. No spoiler protection.
 */
export function TakePanel({
  what,
  showId,
  season,
  episode,
  rating,
  review,
  visibility,
  defaultVisibility,
  othersCount,
  startEditing,
  onSave,
  onClose,
  idKey,
}: {
  /** "Season 2" / "S2 E5": for labels. */
  what: string;
  showId: number;
  season: number;
  episode?: number;
  /** Episodes only: the rating widget. */
  rating?: { value: number | null; onChange: (q: number | null) => void };
  review: string | null;
  visibility: ReviewVisibility | undefined;
  defaultVisibility: ReviewVisibility;
  /** How many reviews of others the viewer may read (0 / null: none to load). */
  othersCount: number;
  startEditing: boolean;
  onSave: (text: string, visibility: ReviewVisibility) => Promise<boolean>;
  onClose: () => void;
  /** Makes the textarea's id unique when several panels can be open on one page (review lists). */
  idKey?: string;
}) {
  const [editing, setEditing] = useState(startEditing || !review);
  const [text, setText] = useState(review ?? "");
  const [vis, setVis] = useState<ReviewVisibility>(visibility ?? defaultVisibility);
  const [saving, setSaving] = useState(false);
  const [cards, setCards] = useState<ReviewCard[] | "error" | null>(othersCount > 0 ? null : []);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = `take-${idKey ?? `${season}-${episode ?? "s"}`}`;

  useEffect(() => {
    if (startEditing) area.current?.focus();
  }, [startEditing]);

  useEffect(() => {
    if (othersCount <= 0) return;
    let live = true;
    void loadReviewsAction({ showId, season, ...(episode === undefined ? {} : { episode }) })
      .catch(() => null)
      .then((r) => live && setCards(r?.ok ? r.cards : "error"));
    return () => {
      live = false;
    };
  }, [showId, season, episode, othersCount]);

  return (
    <div role="group" aria-label={`Rating and reviews of ${what}`} className="mt-3 rounded-xl bg-white/[0.04] px-3.5 py-3.5 text-[14px]">
      {rating && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[13px] text-fg-3">Your rating</span>
          <StarInput value={rating.value} onChange={rating.onChange} size={22} label={`Your rating of ${what}`} />
          <span className="num min-w-[3ch] text-[15px] font-semibold">{rating.value ? fmtStars(rating.value) : ""}</span>
          {rating.value !== null && (
            <button type="button" onClick={() => rating.onChange(null)} className="text-[13px] text-fg-3 underline decoration-line-3 underline-offset-[3px] hover:text-fg">
              Clear
            </button>
          )}
          {rating.value === null && <span className="text-[13px] text-fg-3">Rating it marks it watched.</span>}
        </div>
      )}

      {editing ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const ok = await onSave(text, vis);
            setSaving(false);
            if (ok) setEditing(false);
          }}
        >
          <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-fg-2">
            Your review of {what}
          </label>
          <textarea
            id={id}
            ref={area}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={LIMITS.review}
            rows={4}
            placeholder="What did you think? Plain text only."
            className="w-full resize-y rounded-xl border border-line-2 bg-bg/80 px-3.5 py-2.5 text-[15px] leading-relaxed text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="submit" disabled={saving || !text.trim()} className="hit press btn btn-primary h-9 px-4 text-[14px] disabled:opacity-50">
              {saving ? "Saving…" : "Save review"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (review) {
                  setEditing(false);
                  setText(review);
                } else onClose();
              }}
              className="hit press btn btn-text h-9 text-[14px]"
            >
              Cancel
            </button>
            <label className="ml-auto flex items-center gap-2 text-[13px] text-fg-3">
              Who can read it
              <select value={vis} onChange={(e) => setVis(e.target.value as ReviewVisibility)} className="h-8 rounded-lg border border-line-2 bg-s1 px-2 text-[13px] text-fg">
                {(Object.keys(VIS_LABEL) as ReviewVisibility[]).map((v) => (
                  <option key={v} value={v}>
                    {VIS_LABEL[v]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </form>
      ) : (
        <div>
          <p className="mb-1 text-[13px] font-medium text-fg-2">Your review</p>
          <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.55] text-fg/90">{review}</p>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 text-[13px] text-fg-3">
            <span>{VIS_LABEL[visibility ?? defaultVisibility]} can read it</span>
            <button type="button" onClick={() => setEditing(true)} className="underline decoration-line-3 underline-offset-[3px] hover:text-fg">
              Edit
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm("Delete your review?")) return;
                if (await onSave("", vis)) {
                  setText("");
                  setEditing(true);
                }
              }}
              className="underline decoration-line-3 underline-offset-[3px] hover:text-fg"
            >
              Delete
            </button>
          </p>
        </div>
      )}

      {othersCount > 0 && (
        <div className="mt-4 border-t border-line pt-3.5">
          <p className="mb-2 text-[13px] font-medium text-fg-2">What others wrote</p>
          {cards === null ? (
            <div className="skeleton h-14 rounded-lg" aria-busy />
          ) : cards === "error" ? (
            <p className="text-[13px] text-fg-3">Couldn’t load the reviews.</p>
          ) : (
            <ul className="divide-y divide-line">
              {cards.map((c) => (
                <li key={c.who.handle} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <Link href={`/u/${c.who.handle}`} aria-label={c.who.name}>
                    <Avatar name={c.who.name} image={c.who.image} className="size-8 text-xs" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] leading-snug">
                      <Link href={`/u/${c.who.handle}`} className="font-semibold hover:underline">
                        {c.who.name}
                      </Link>
                      <span className="ml-2 text-fg-3">
                        {c.rating ? `${fmtStars(c.rating)}★ · ` : ""}
                        {c.friend ? "Friend" : "Public"} · {ago(new Date(c.at))}
                      </span>
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-[1.55] text-fg/90">{c.review}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
