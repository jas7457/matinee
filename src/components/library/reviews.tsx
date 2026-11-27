import Link from "next/link";
import { db } from "@/db";
import { GRID, MovieCard } from "@/components/movie-card";
import { Poster } from "@/components/poster";
import { ShowCard } from "@/components/show-card";
import { ago } from "@/components/social/activity-list";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { fmtShort, usDay } from "@/lib/format";
import { RATINGS_CAP, REVIEWS_CAP } from "@/lib/library";
import { countMyRatingsAndReviews, getMyRatings, getMyReviews, type MyRating, type MyReview } from "@/lib/library-queries";
import { fmtStars } from "@/lib/limits";
import { parseFilters } from "@/lib/movie-filters";
import type { Prefs } from "@/lib/prefs";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { Section, SeeAll } from "./section";

/**
 * Section 5: "Ratings & reviews". Two parts with a clean seam so the full "My reviews" section (episodes and seasons too, item #8) can
 * replace `MyReviews` without touching the page: `MyRatings` (poster cards of what I rated) and `MyReviews` (my written reviews).
 * Both are scoped to the session user, movies and shows mixed, newest first.
 */
export async function RatingsAndReviews({ userId, prefs, allRatings, allReviews }: { userId: string; prefs: Prefs; allRatings: boolean; allReviews: boolean }) {
  const counts = await countMyRatingsAndReviews(db, userId);
  return (
    <Section id="reviews" title="Ratings & reviews">
      {counts.ratings === 0 && counts.reviews === 0 ? (
        <p className="max-w-[56ch] text-[15px] leading-normal text-fg-2">Rate a movie or show, or write a review, and it shows up here. Open any title and use the stars.</p>
      ) : (
        <div className="space-y-10">
          {counts.ratings > 0 && <MyRatings userId={userId} prefs={prefs} total={counts.ratings} all={allRatings} />}
          {counts.reviews > 0 && <MyReviews userId={userId} total={counts.reviews} all={allReviews} />}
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

export async function MyReviews({ userId, total, all }: { userId: string; total: number; all: boolean }) {
  const rows: MyReview[] = await getMyReviews(db, userId, all ? 100 : REVIEWS_CAP);
  return (
    <div>
      <div className="mb-1 flex items-center">
        <h3 className="text-[15px] font-semibold text-[var(--heading)]">
          Your reviews <span className="num ml-1.5 font-medium text-fg-3">{total}</span>
        </h3>
        <span className="ml-auto">{!all && total > REVIEWS_CAP && <SeeAll href="/library?reviews=all#reviews" n={total} />}</span>
      </div>
      <ul className="max-w-[760px] divide-y divide-line border-y border-line">
        {rows.map((r) => {
          const href = `/${r.mediaType === "tv" ? "tv" : "movie"}/${r.tmdbId}`;
          return (
            <li key={`${r.mediaType}-${r.tmdbId}`} className="flex gap-4 py-5">
              <Link href={href} className="relative h-[90px] w-[60px] shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10">
                <Poster title={r.title} posterPath={r.posterPath} size="w185" />
              </Link>
              <div className="min-w-0 flex-1">
                <p className="text-[15px]">
                  <Link href={href} className="font-semibold hover:underline">
                    {r.title}
                  </Link>
                  {r.mediaType === "tv" && <span className="ml-2 text-[13px] text-fg-3">TV</span>}
                  {r.rating ? <span className="num ml-2 text-fg-2">{fmtStars(r.rating)}★</span> : null}
                </p>
                {/* Plain text only: React escapes it; line breaks come from CSS. */}
                <p className="mt-1.5 line-clamp-6 whitespace-pre-wrap break-words text-[15px] leading-[1.6] text-fg/90">{r.review}</p>
                <p className="mt-2 text-[13px] text-fg-3">
                  {ago(r.at)} · {r.visibility === "private" ? "Only you" : r.visibility === "friends" ? "Friends" : "Everyone"} can read it
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
