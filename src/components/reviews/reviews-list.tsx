"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { reviewTitle } from "@/app/account-actions";
import { loadReviewsPageAction } from "@/app/review-actions";
import { reviewEpisodeAction, reviewSeasonAction } from "@/app/tv-actions";
import { fmtStars } from "@/lib/limits";
import type { ReviewKind, ReviewRowData } from "@/lib/review-rows";
import { Pencil, Trash } from "../icons";
import { ago } from "../social/activity-list";
import { TakePanel } from "../show-detail/take-panel";

type Vis = "private" | "friends" | "public";
const VIS_LABEL: Record<Vis, string> = { private: "Only you", friends: "Friends", public: "Everyone" };
const IMG = "https://image.tmdb.org/t/p";
/** A review this long gets a "Read more" (the clamp is 4 lines). */
const LONG = 240;

const keyOf = (r: ReviewRowData) => `${r.kind}-${r.tmdbId}-${r.season ?? 0}-${r.episode ?? 0}`;

/** Save (or, with empty text, delete) the review behind a row, through the same actions the title / season / episode pages use. */
async function saveRow(r: ReviewRowData, text: string, visibility: Vis): Promise<{ ok: true } | { ok: false; error: string }> {
  const res =
    r.kind === "movie" || r.kind === "tv"
      ? await reviewTitle({ tmdbId: r.tmdbId, mediaType: r.kind, text, visibility })
      : r.kind === "season"
        ? await reviewSeasonAction({ showId: r.tmdbId, season: r.season, text, visibility })
        : await reviewEpisodeAction({ showId: r.tmdbId, season: r.season, episode: r.episode, text, visibility });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

/** Poster (or, for an episode that has one, its still) linking to where the review lives. */
function Thumb({ r }: { r: ReviewRowData }) {
  const still = r.kind === "episode" && !!r.stillPath;
  const src = still ? `${IMG}/w185${r.stillPath}` : r.posterPath ? `${IMG}/w185${r.posterPath}` : null;
  return (
    <Link href={r.href} aria-label={`${r.title}${r.label ? `, ${r.label}` : ""}`} className={`relative shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10 ${still ? "h-[68px] w-[120px] max-[700px]:h-[54px] max-[700px]:w-[96px]" : "h-[90px] w-[60px]"}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <span className="flex size-full items-center justify-center font-serif text-3xl text-fg/25">{r.title.replace(/^(the|a|an) /i, "")[0]}</span>
      )}
    </Link>
  );
}

const quiet = "inline-flex items-center gap-1 text-[13px] text-fg-3 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg disabled:opacity-60";

function Row({ r, editable, defaultVisibility, onChange, onRemove }: { r: ReviewRowData; editable: boolean; defaultVisibility: Vis; onChange: (next: ReviewRowData) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const long = r.review.length > LONG || r.review.split("\n").length > 4;

  return (
    <li className="py-5">
      <div className="flex gap-4">
        <Thumb r={r} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-snug">
            <Link href={r.href} className="font-semibold hover:underline">
              {r.title}
            </Link>
            {r.label && <span className="ml-2 text-fg-2">{r.label}</span>}
            {r.kind !== "movie" && <span className="ml-2 rounded-md border border-line-2 px-1.5 py-[3px] align-[1px] text-[11px] font-semibold leading-none text-fg-3">TV</span>}
            {r.rating ? <span className="num ml-2 text-fg-2">{fmtStars(r.rating)}★</span> : null}
          </p>
          {/* Plain text only: React escapes it; line breaks come from CSS. */}
          <p className={`mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-[1.6] text-fg/90 ${open ? "" : "line-clamp-4"}`}>{r.review}</p>
          {long && (
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1 text-[13px] font-medium text-fg-2 hover:text-fg">
              {open ? "Show less" : "Read more"}
            </button>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-fg-3">
            <span>{ago(new Date(r.at))}</span>
            {editable && <span className="rounded-md border border-line-2 px-1.5 py-[3px] text-[11px] font-semibold leading-none">{VIS_LABEL[r.visibility]}</span>}
            {editable && !confirm && (
              <>
                <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing} className={quiet}>
                  <Pencil className="size-3.5" />
                  Edit
                </button>
                <button type="button" onClick={() => setConfirm(true)} className={quiet}>
                  <Trash className="size-3.5" />
                  Delete
                </button>
              </>
            )}
            {editable && confirm && (
              <span className="flex items-center gap-3">
                <span className="text-fg-2">Delete this review?</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    const res = await saveRow(r, "", r.visibility).catch(() => null);
                    setBusy(false);
                    if (res?.ok) return onRemove();
                    setError(res && !res.ok ? res.error : "Couldn’t delete. Please try again.");
                    setConfirm(false);
                  }}
                  className="text-[13px] font-semibold text-[#ff8a8a] hover:text-[#ffb0b0] disabled:opacity-60"
                >
                  {busy ? "Deleting…" : "Delete"}
                </button>
                <button type="button" onClick={() => setConfirm(false)} className="text-[13px] text-fg-2 hover:text-fg">
                  Cancel
                </button>
              </span>
            )}
          </p>
          {error && (
            <p role="alert" className="mt-1.5 text-[13px] text-[#ff8a8a]">
              {error}
            </p>
          )}
        </div>
      </div>
      {editable && editing && (
        <div className="min-[701px]:ml-[76px]">
          <TakePanel
            idKey={keyOf(r)}
            what={r.label ? `${r.title} ${r.label.split(" · ")[0]}` : r.title}
            showId={r.tmdbId}
            season={r.season ?? 0}
            episode={r.episode ?? undefined}
            review={r.review}
            visibility={r.visibility}
            defaultVisibility={defaultVisibility}
            othersCount={0}
            startEditing
            onSave={async (text, vis) => {
              setError(null);
              const res = await saveRow(r, text, vis).catch(() => null);
              if (!res?.ok) {
                setError(res && !res.ok ? res.error : "Couldn’t save. Please try again.");
                return false;
              }
              if (text.trim() === "") onRemove();
              else {
                onChange({ ...r, review: text.trim(), visibility: vis, at: new Date().toISOString() });
                setEditing(false);
              }
              return true;
            }}
            onClose={() => setEditing(false)}
          />
        </div>
      )}
    </li>
  );
}

/**
 * A list of reviews (Library → My reviews, a profile's Reviews tab): thumbnail, title and label ("S2 E5 · Name"), stars, the review clamped
 * with Read more, when, who can read it, a link. `editable` (my own list) adds Edit (the same editor as the season / episode panels) and
 * Delete (asks first). "Show more" loads the next page through `loadReviewsPageAction`, always as the session user (`handle` = whose list).
 * The first page comes from the server; remount (`key` by filter) to start over. Names and text render as React text only.
 */
export function ReviewsList({ initial, hasMore: initialMore, kind, handle, editable, defaultVisibility = "friends", empty }: { initial: ReviewRowData[]; hasMore: boolean; kind: ReviewKind; /** Whose list (omitted = mine). */ handle?: string; editable: boolean; defaultVisibility?: Vis; empty: React.ReactNode }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [more, setMore] = useState(initialMore);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMore = async () => {
    setLoading(true);
    setError(null);
    const res = await loadReviewsPageAction({ kind, page: page + 1, ...(handle ? { handle } : {}) }).catch(() => null);
    setLoading(false);
    if (!res?.ok) return setError(res && !res.ok ? res.error : "Couldn’t load more. Please try again.");
    setRows((cur) => {
      const have = new Set(cur.map(keyOf));
      return [...cur, ...res.items.filter((i) => !have.has(keyOf(i)))];
    });
    setMore(res.hasMore);
    setPage(page + 1);
  };

  if (rows.length === 0 && !more) return <>{empty}</>;
  return (
    <div className="max-w-[760px]">
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((r) => (
          <Row
            key={keyOf(r)}
            r={r}
            editable={editable}
            defaultVisibility={defaultVisibility}
            onChange={(next) => setRows((cur) => cur.map((x) => (keyOf(x) === keyOf(next) ? next : x)).sort((a, b) => b.at.localeCompare(a.at)))}
            onRemove={() => {
              setRows((cur) => cur.filter((x) => keyOf(x) !== keyOf(r)));
              router.refresh(); // the counts on the filter pills
            }}
          />
        ))}
      </ul>
      {more && (
        <button type="button" disabled={loading} onClick={() => void loadMore()} className="mt-5 inline-flex h-10 items-center rounded-full border border-line-3 px-5 text-sm font-medium text-fg transition-colors hover:border-fg-3 disabled:opacity-60">
          {loading ? "Loading…" : "Show more"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
    </div>
  );
}
