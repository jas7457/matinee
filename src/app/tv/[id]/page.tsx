import type { Metadata } from "next";
import { titleMetadata } from "@/lib/page-title";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { after, connection } from "next/server";
import { Suspense } from "react";
import { BACKDROP_PARAM, parseBackdropVariant } from "@/lib/backdrop-lab";
import { NotifyBell } from "@/components/show-detail/notify-bell";
import { Seasons } from "@/components/show-detail/seasons-server";
import { getShowNotifyMode, watchedEpisodeCount } from "@/lib/tv-ui-queries";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { showThemeOf, ShowDetailView } from "@/components/show-detail/show-detail";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { FriendsOnTitle } from "@/components/social/friends-on-title";
import { ListsWithMovie } from "@/components/lists/lists-with-movie";
import { authEnabled } from "@/lib/auth-config";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { listsWithMovie } from "@/lib/lists";
import { getPrivacy } from "@/lib/profile";
import { getFriendsOnTitle } from "@/lib/social-queries";
import { parseShowFilters } from "@/lib/show-filters";
import { getShowDetail, getSimilarShows } from "@/lib/shows-query";
import { keyStates, titleKey } from "@/lib/title-key";
import { getTitle, getTitleStates } from "@/lib/titles";
import { getShowExtras } from "@/lib/tmdb-show-extras";
import { getDefaults } from "@/lib/user-prefs";
import { runOnce } from "@/sync/ondemand";
import { ensureShowBudgeted, fetchShowRatingsOnDemand, showDetailsStale, showRatingsWanted } from "@/sync/tv-ondemand";
import { syncShow } from "@/sync/tv";

export async function generateMetadata({ params }: PageProps<"/tv/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d{1,8}$/.test(id)) return titleMetadata(null);
  const [s] = await db
    .select({ name: schema.shows.name, date: schema.shows.firstAirDate, overview: schema.shows.overview, backdropPath: schema.shows.backdropPath, posterPath: schema.shows.posterPath })
    .from(schema.shows)
    .where(eq(schema.shows.tmdbId, Number(id)))
    .catch(() => []);
  return titleMetadata(s ?? null);
}

/** Shows we've never seen are fetched from TMDB on first view: at most this many new ones per minute per IP (per server instance). */
const newShowLimiter = createLimiter(20, 60_000);

export default function ShowPage({ params, searchParams }: PageProps<"/tv/[id]">) {
  return (
    <>
      {/* The header floats over the hero artwork. */}
      <div className="relative flex-1">
        {/* The header is inside the boundary so it can take the show's accent (server-rendered, no flash of coral). While loading it is neutral. */}
        <Suspense
          fallback={
            <>
              <SiteHeader overlay accent="var(--fg-3)" />
              <main>
                <DetailSkeleton />
              </main>
            </>
          }
        >
          <Detail params={params} searchParams={searchParams} />
        </Suspense>
      </div>
      <SiteFooter />
    </>
  );
}

async function Detail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { id: raw } = await params;
  // Digits only (no "1e3", no signs or decimals), at most 8 of them.
  if (!/^\d{1,8}$/.test(raw)) notFound();
  const id = Number(raw);
  if (id <= 0) notFound();

  // Same review-count thresholds as the list (my defaults), so faded scores match.
  const { prefs, user } = await getDefaults();
  const f = parseShowFilters(prefs);
  // Any TMDB show opens: one we don't have yet is fetched now (a normal `shows` row; it is only *listed* if it passes the catalog rules).
  const known = (await db.select({ id: schema.shows.tmdbId }).from(schema.shows).where(eq(schema.shows.tmdbId, id))).length > 0;
  if (!known) {
    if (!newShowLimiter.hit(clientIp(await headers()))) return <SlowDown />;
    const got = await ensureShowBudgeted(db, id);
    if (got === "missing") notFound();
    if (got === "budget") return <SlowDown busy />;
  }
  const [show, extras] = await Promise.all([getShowDetail(db, id, f, { fetchIfMissing: false }), getShowExtras(id).catch(() => null)]);
  if (!show || show.adult) notFound();

  // After the page is sent: refresh stale TMDB details, and look the scores up on MDBList (own small daily budget). Never blocks the page.
  const stale = showDetailsStale(show);
  const wantRatings = showRatingsWanted({ fetchedAt: show.ratingsFetchedAt, nextRefreshAt: show.ratingsNextRefreshAt });
  if (stale || wantRatings) {
    after(async () => {
      try {
        if (stale) await runOnce(`show-details:${id}`, () => syncShow(db, id));
        if (wantRatings && process.env.MDBLIST_API_KEY) await runOnce(`show-ratings:${id}`, async () => void (await fetchShowRatingsOnDemand(db, id)));
      } catch (err) {
        console.error(`background refresh failed for show ${id}:`, err instanceof Error ? err.message : err);
      }
    });
  }
  // First view of a show with no scores at all: they arrive in a few seconds, so look again once.
  const ratingsPending = !show.ratingsFetchedAt && !!process.env.MDBLIST_API_KEY;
  // Shows you can watch now: TMDB's recommendations that we list, then the closest by genre.
  const similar = await getSimilarShows(db, id, f, 8).catch(() => []);

  const saved: Record<number, ClientTitle> = {};
  if (user) {
    const [mine, others, episodes] = await Promise.all([
      getTitle(db, user.id, id, "tv").catch(() => null),
      getTitleStates(db, user.id, similar.map((m) => m.tmdbId), "tv").catch(() => ({})),
      watchedEpisodeCount(db, user.id, id).catch(() => undefined),
    ]);
    Object.assign(saved, keyStates(others, "tv"));
    if (mine) {
      saved[titleKey("tv", id)] = {
        status: mine.status,
        rating: mine.rating,
        review: mine.review,
        reviewVisibility: mine.reviewVisibility,
        reviewCreatedAt: mine.reviewCreatedAt?.toISOString() ?? null,
        reviewUpdatedAt: mine.reviewUpdatedAt?.toISOString() ?? null,
        episodes,
      };
    }
  }
  // Friends who have this show, and my default review visibility (signed in only).
  const [social, privacy] = user
    ? await Promise.all([getFriendsOnTitle(db, user.id, id, "tv").catch(() => null), getPrivacy(db, user.id).catch(() => null)])
    : [null, null];
  // Lists that hold this show and that I may see (mine, shared with me, friends', public).
  const withShow = await listsWithMovie(db, user?.id ?? null, id, 8, "tv").catch(() => []);
  // `?season=N` opens that season in the Seasons section (a link from a notification, a refresh).
  const seasonRaw = (await searchParams).season;
  // Design lab only: `?backdrop=soft|medium|strong` pins the backdrop behind the page. Off by default.
  const backdropVariant = parseBackdropVariant((await searchParams)[BACKDROP_PARAM]);
  const season = typeof seasonRaw === "string" && /^\d{1,3}$/.test(seasonRaw) ? Number(seasonRaw) : null;
  const notifyMode = user ? await getShowNotifyMode(db, user.id, id).catch(() => null) : null;
  const view = (
    <ShowDetailView
      backdropVariant={backdropVariant}
      show={show}
      extras={extras}
      similar={similar}
      mine={(prefs.services ?? "").split(",").filter(Boolean)}
      ratingsPending={ratingsPending}
      friends={social ? <FriendsOnTitle entries={social.entries} average={social.average} /> : undefined}
      lists={<ListsWithMovie lists={withShow} />}
      friendsAverage={social?.average}
      defaultReviewVisibility={privacy?.defaultReviewVisibility}
      bell={authEnabled() ? <NotifyBell showId={id} initialMode={notifyMode} /> : undefined}
      seasons={
        <Suspense fallback={<div className="skeleton h-40 rounded-2xl" />}>
          <Seasons showId={id} userId={user?.id ?? null} season={season} defaultVisibility={privacy?.defaultReviewVisibility} />
        </Suspense>
      }
    />
  );
  return (
    <>
      <SiteHeader overlay accent={showThemeOf(show).vars["--accent"]} />
      <main>
        {authEnabled() ? (
          <TitlesProvider initial={saved} signedIn={!!user}>
            {view}
          </TitlesProvider>
        ) : (
          view
        )}
      </main>
    </>
  );
}

function SlowDown({ busy = false }: { busy?: boolean }) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex flex-col items-center py-24 text-center">
        <h1 className="font-serif text-5xl leading-none">{busy ? "Busy day." : "Easy there."}</h1>
        <p className="mt-4 max-w-sm text-fg-2">{busy ? "We’ve looked up a lot of new shows today. Try this one again tomorrow." : "You’re opening a lot of new shows at once. Give it a minute and try again."}</p>
      </main>
    </>
  );
}

function DetailSkeleton() {
  return (
    <>
      <div className="h-[360px] min-[701px]:h-[512px] min-[1180px]:h-[592px]" />
      <div className="wrap -mt-[110px] flex gap-4 min-[701px]:-mt-[230px] min-[701px]:gap-9 min-[1180px]:-mt-[330px]">
        <div className="skeleton aspect-[2/3] w-[124px] shrink-0 rounded-xl min-[701px]:w-[240px] min-[1180px]:w-[300px]" />
        <div className="flex-1 space-y-4 pt-[40px] min-[1180px]:pt-[150px]">
          <div className="skeleton h-12 w-2/3 rounded" />
          <div className="skeleton h-5 w-1/3 rounded" />
          <div className="skeleton h-16 w-full rounded-2xl" />
        </div>
      </div>
    </>
  );
}
