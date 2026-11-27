import { db } from "@/db";
import { GRID, MovieCard } from "@/components/movie-card";
import { ShowCard } from "@/components/show-card";
import { KindFilter } from "@/components/reviews/kind-filter";
import { ReviewsList } from "@/components/reviews/reviews-list";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { fmtShort, usDay } from "@/lib/format";
import { RATINGS_CAP } from "@/lib/library";
import { countMyRatingsAndReviews, getMyRatings, type MyRating } from "@/lib/library-queries";
import { getPrivacy } from "@/lib/profile";
import { REVIEW_FILTERS, toRow, type ReviewKind } from "@/lib/review-rows";
import { countMyReviews, getMyReviews } from "@/lib/tv-reviews";
import { fmtStars } from "@/lib/limits";
import { parseFilters } from "@/lib/movie-filters";
import type { Prefs } from "@/lib/prefs";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { Section, SeeAll } from "./section";

/**
 * Section 5: "Ratings & reviews": `MyRatings` (poster cards of what I rated, movies and shows mixed) and `MyReviews` (everything I wrote,
 * with a kind filter, paging and Edit / Delete). Both are scoped to the session user, newest first.
 */
export async function RatingsAndReviews({ userId, prefs, allRatings, reviewKind }: { userId: string; prefs: Prefs; allRatings: boolean; reviewKind: ReviewKind }) {
  const counts = await countMyRatingsAndReviews(db, userId);
  return (
    <Section id="reviews" title="Ratings & reviews">
      {counts.ratings === 0 && counts.reviews === 0 ? (
        <p className="max-w-[56ch] text-[15px] leading-normal text-fg-2">Rate a movie or show, or write a review, and it shows up here. Open any title and use the stars.</p>
      ) : (
        <div className="space-y-10">
          {counts.ratings > 0 && <MyRatings userId={userId} prefs={prefs} total={counts.ratings} all={allRatings} />}
          {counts.reviews > 0 && <MyReviews userId={userId} kind={reviewKind} />}
        </div>
      )}
    </Section>
  );
}

const date = (d: Date) => fmtShort(usDay(d));

export async function MyRatings({ userId, prefs, total, all }: { userId: string; prefs: Prefs; total: number; all: boolean }) {
  const rows: MyRating[] = await getMyRatings(db, userId, parseFilters(prefs), all ? 200 : RATINGS_CAP);
  const [ms, ss] = await Promise.all([
    getTitleStates(db, userId, rows.filter((r) => r.mediaType === "movie").map((r) => r.tmdbId), "movie").catch(() => ({})),
    getTitleStates(db, userId, rows.filter((r) => r.mediaType === "tv").map((r) => r.tmdbId), "tv").catch(() => ({})),
  ]);
  const initial: Record<number, ClientTitle> = { ...ms, ...keyStates(ss, "tv") };
  return (
    <div>
      <div className="mb-3 flex items-center">
        <h3 className="text-[15px] font-semibold text-[var(--heading)]">
          Your ratings <span className="num ml-1.5 font-medium text-fg-3">{total}</span>
        </h3>
        <span className="ml-auto">{!all && total > RATINGS_CAP && <SeeAll href="/library?ratings=all#reviews" n={total} />}</span>
      </div>
      <TitlesProvider initial={initial} signedIn>
        <div className={GRID}>
          {rows.map((r, i) => {
            const note = `${fmtStars(r.rating)}★ · Rated ${date(r.ratedAt)}`;
            return r.show ? (
              <ShowCard key={`tv-${r.tmdbId}`} show={r.show} priority={i < 6} chip={{ label: "TV" }} note={note} />
            ) : r.movie ? (
              <MovieCard key={`m-${r.tmdbId}`} movie={r.movie} priority={i < 6} note={note} />
            ) : null;
          })}
        </div>
      </TitlesProvider>
    </div>
  );
}

/**
 * "My reviews": everything I wrote — movies, shows, seasons, episodes — newest first, with an All · Movies · TV · Seasons · Episodes filter
 * (`?rk=`), "Show more", and Edit / Delete on each row (`ReviewsList`). Scoped to the session user; every visibility is mine to read.
 */
export async function MyReviews({ userId, kind }: { userId: string; kind: ReviewKind }) {
  const [counts, list, privacy] = await Promise.all([countMyReviews(db, userId), getMyReviews(db, userId, { kind }), getPrivacy(db, userId)]);
  const href = (k: ReviewKind) => `/library${k === "all" ? "" : `?rk=${k}`}#reviews`;
  return (
    <div>
      <h3 className="mb-3 text-[15px] font-semibold text-[var(--heading)]">
        Your reviews <span className="num ml-1.5 font-medium text-fg-3">{counts.all}</span>
      </h3>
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
