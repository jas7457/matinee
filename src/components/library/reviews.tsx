import { db } from "@/db";
import { KindFilter } from "@/components/reviews/kind-filter";
import { ReviewsList } from "@/components/reviews/reviews-list";
import { getPrivacy } from "@/lib/profile";
import { REVIEW_FILTERS, toRow, type ReviewKind } from "@/lib/review-rows";
import { countMyReviews, getMyReviews } from "@/lib/tv-reviews";
import { Section } from "./section";

/**
 * Section 5: "Reviews": everything I wrote (movies, shows, seasons, episodes), with a kind filter, paging and Edit / Delete. My ratings are not a
 * block of their own any more: they are the Rating filter of the shelves above (the "Ratings" jump link opens it). Scoped to the session user.
 */
export async function Reviews({ userId, kind }: { userId: string; kind: ReviewKind }) {
  const counts = await countMyReviews(db, userId);
  return (
    <Section id="reviews" title="Reviews" count={counts.all}>
      {counts.all === 0 ? <p className="max-w-[56ch] text-[15px] leading-normal text-fg-2">Write a review on any movie, show, season or episode and it shows up here.</p> : <MyReviews userId={userId} kind={kind} counts={counts} />}
    </Section>
  );
}

/**
 * "My reviews": everything I wrote — movies, shows, seasons, episodes — newest first, with an All · Movies · TV · Seasons · Episodes filter
 * (`?rk=`), "Show more", and Edit / Delete on each row (`ReviewsList`). Scoped to the session user; every visibility is mine to read.
 */
async function MyReviews({ userId, kind, counts }: { userId: string; kind: ReviewKind; counts: Record<ReviewKind, number> }) {
  const [list, privacy] = await Promise.all([getMyReviews(db, userId, { kind }), getPrivacy(db, userId)]);
  const href = (k: ReviewKind) => `/library${k === "all" ? "" : `?rk=${k}`}#reviews`;
  return (
    <div>
      <KindFilter current={kind} counts={counts} href={href} />
      <ReviewsList
        key={kind}
        initial={list.items.map(toRow)}
        hasMore={list.hasMore}
        kind={kind}
        editable
        defaultVisibility={privacy.defaultReviewVisibility}
        empty={<p className="border-y border-line py-6 text-[15px] text-fg-3">{REVIEW_FILTERS.find((f) => f.kind === kind)?.label === "All" ? "No reviews yet." : `No ${REVIEW_FILTERS.find((f) => f.kind === kind)!.label.toLowerCase()} reviews yet.`}</p>}
      />
    </div>
  );
}
