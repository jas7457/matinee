import Link from "next/link";
import { REVIEWS_HIDDEN_TEXT } from "@/lib/hide-ratings";
import { fmtStars } from "@/lib/limits";
import { SHELF_LABEL } from "@/lib/shelves";
import type { FriendOnTitle } from "@/lib/social-queries";
import { Avatar } from "../account/account-menu";
import { ago } from "./activity-list";

/** "Friends" on the movie page: who has this movie, their shelf, rating and review (only what they let you see). Text only. */
export function FriendsOnTitle({ entries, average, reviewsHidden = false }: { entries: FriendOnTitle[]; average: { stars: number; count: number } | null; /** "Hide ratings": the entries carry no stars or reviews; a quiet line says so. */ reviewsHidden?: boolean }) {
  if (entries.length === 0) return null;
  return (
    <section aria-label="Friends">
      <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
        Friends
        <small className="text-sm font-normal tracking-normal text-fg-3">
          {entries.length} {entries.length === 1 ? "friend" : "friends"}
          {average ? ` · average ${average.stars}★` : ""}
        </small>
      </h2>
      <ul className="max-w-[640px] divide-y divide-line border-y border-line">
        {entries.map((e) => (
          <li key={e.handle} className="flex items-start gap-3.5 py-3.5">
            <Link href={`/u/${e.handle}`} aria-label={e.name}>
              <Avatar name={e.name} image={e.image} className="size-9 text-xs" />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-snug">
                <Link href={`/u/${e.handle}`} className="font-semibold hover:underline">
                  {e.name}
                </Link>
                <span className="ml-2 text-fg-3">
                  {[e.status ? SHELF_LABEL[e.status] : null, e.rating ? `${fmtStars(e.rating)}★` : null].filter(Boolean).join(" · ")}
                </span>
              </p>
              {e.review && <p className="mt-1.5 line-clamp-6 whitespace-pre-wrap break-words text-[15px] leading-[1.55] text-fg/90">{e.review}</p>}
              {e.review && e.reviewAt && <p className="mt-1 text-[13px] text-fg-3">{ago(e.reviewAt)}</p>}
            </div>
          </li>
        ))}
      </ul>
      {reviewsHidden && <p className="mt-3 text-[13px] text-fg-3">{REVIEWS_HIDDEN_TEXT}</p>}
    </section>
  );
}
