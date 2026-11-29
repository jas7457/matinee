import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Avatar } from "@/components/account/account-menu";
import { Bookmark, Film } from "@/components/icons";
import { ListRow } from "@/components/lists/list-ui";
import { CardSkeleton, GRID, MovieCard } from "@/components/movie-card";
import { ShowCard } from "@/components/show-card";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { PersonLink } from "@/components/social/person-row";
import { BlockButton, PersonActions } from "@/components/social/person-actions";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { ScrollToCurrent } from "@/components/scroll-to-current";
import { ScrollFade } from "@/components/scroll-fade";
import { fmtShort, usDay } from "@/lib/format";
import { fmtStars } from "@/lib/limits";
import { profileListCount, profileLists } from "@/lib/lists";
import { mutedHandles, toRelation } from "@/lib/friends";
import { parseFilters } from "@/lib/movie-filters";
import type { MovieItem } from "@/lib/movies-query";
import { showAsMovie } from "@/lib/show-as-movie";
import type { ShowItem } from "@/lib/shows-query";
import { SHELF_LABEL, type Shelf } from "@/lib/shelves";
import { keyStates } from "@/lib/title-key";
import { KindFilter } from "@/components/reviews/kind-filter";
import { ReviewsList } from "@/components/reviews/reviews-list";
import { getPrivacy } from "@/lib/profile";
import { parseReviewKind, toRow, type ReviewKind } from "@/lib/review-rows";
import { countVisibleReviews, getVisibleReviewsForUser } from "@/lib/tv-reviews";
import { FRIENDS_MAX, FRIENDS_PAGE, getProfile, getProfileCounts, getProfileFriends, getProfileRatings, type ProfileFriends, type ProfileView } from "@/lib/social-queries";
import { getShelf, getShowShelf, getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";
import { HANDLE_RE, type MediaType } from "@/lib/validation";

// The handle is already in the URL, so the tab title shows nothing the page doesn't.
export async function generateMetadata({ params }: PageProps<"/u/[handle]">): Promise<Metadata> {
  const handle = decodeURIComponent((await params).handle).replace(/^@/, "").toLowerCase();
  return { title: pageTitle(HANDLE_RE.test(handle) ? `@${handle}` : "Profile") };
}

export default function ProfilePage({ params, searchParams }: PageProps<"/u/[handle]">) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-10">
        <Suspense
          fallback={
            <div className="mt-8">
              <div className="skeleton mb-10 h-20 max-w-[420px] rounded-2xl" />
              <div className={GRID}>
                {Array.from({ length: 5 }, (_, i) => (
                  <CardSkeleton key={i} />
                ))}
              </div>
            </div>
          }
        >
          <Profile params={params} searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

const TABS = [
  { id: "watching", label: "Watching", shelf: "watching" },
  { id: "want", label: "Want to watch", shelf: "want_to_watch" },
  { id: "watched", label: "Watched", shelf: "watched" },
  { id: "stopped", label: "Stopped watching", shelf: "stopped" },
  { id: "ratings", label: "Ratings", shelf: null },
  { id: "reviews", label: "Reviews", shelf: null },
  { id: "friends", label: "Friends", shelf: null },
  { id: "lists", label: "Lists", shelf: null },
] as const;
type TabId = (typeof TABS)[number]["id"];

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const day = (d: Date) => fmtShort(usDay(d));

async function Profile({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { handle: raw } = await params;
  const handle = decodeURIComponent(raw).toLowerCase();
  // Profiles are for signed-in people only (the invite link works: sign in, then you land back here).
  const { prefs, user } = await getDefaults();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/u/${handle}`)}`);
  if (!HANDLE_RE.test(handle)) notFound();
  // Missing, or blocked either way: the same 404.
  const profile = await getProfile(db, user.id, handle);
  if (!profile) notFound();

  const sp = await searchParams;
  const wanted = one(sp.tab);
  // Movies or TV (shelves, ratings and reviews are per media type; friends and lists are not).
  const media: MediaType = one(sp.type) === "tv" ? "tv" : "movie";
  const shown = Math.min(FRIENDS_MAX, Math.max(FRIENDS_PAGE, Math.floor(Number(one(sp.n))) || FRIENDS_PAGE));
  const [counts, friends, listCount, reviewCounts] = await Promise.all([getProfileCounts(db, user.id, profile, media), getProfileFriends(db, user.id, profile, shown), profileListCount(db, profile.id, toRelation(profile.relation)), countVisibleReviews(db, user.id, profile.id)]);
  const muted = await mutedHandles(db, user.id);
  // "Stopped watching" is a TV shelf only.
  const visibleTabs = TABS.filter((t) => (t.id === "stopped" && media !== "tv" ? false : t.id === "reviews" || t.id === "lists" ? true : t.id === "friends" ? profile.friendsVisible : profile.shelvesVisible));
  const tab: TabId = visibleTabs.find((t) => t.id === wanted)?.id ?? (profile.shelvesVisible ? "watched" : "reviews");
  const f = parseFilters(prefs);
  const self = profile.relation === "self";
  const tabHref = (id: TabId, m: MediaType = media) => `/u/${profile.handle}?tab=${id}${m === "tv" && id !== "friends" && id !== "lists" && id !== "reviews" ? "&type=tv" : ""}`;
  // Reviews has its own kind filter (movies, shows, seasons, episodes), so the Movies / TV switch doesn't apply there (nor to friends and lists).
  const perMedia = tab !== "friends" && tab !== "lists" && tab !== "reviews";
  const reviewKind = parseReviewKind(sp.kind);
  const count = (id: TabId) => (id === "lists" ? listCount : id === "friends" ? (friends.total ?? 0) : id === "ratings" ? counts.ratings : id === "reviews" ? reviewCounts.all : counts.shelves[TABS.find((t) => t.id === id)!.shelf as Shelf]);

  return (
    <>
      <header className="mb-8 mt-6 grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-4 min-[701px]:mt-8 min-[701px]:grid-cols-[auto_1fr_auto] min-[701px]:gap-x-6">
        <Avatar name={profile.name} image={profile.image} className="size-16 text-xl min-[701px]:size-20 min-[701px]:text-2xl" />
        <div className="min-w-0">
          <h1 className="break-words text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">{profile.name}</h1>
          <p className="mt-0.5 text-[15px] text-fg-3">@{profile.handle}</p>
          {!self && friends.mutual ? (
            <p className="mt-1 text-[13px] text-fg-3">
              {profile.friendsVisible ? (
                <Link href={`/u/${profile.handle}?tab=friends`} className="hover:text-fg hover:underline">
                  <span className="num">{friends.mutual}</span> mutual {friends.mutual === 1 ? "friend" : "friends"}
                </Link>
              ) : (
                <><span className="num">{friends.mutual}</span> mutual {friends.mutual === 1 ? "friend" : "friends"}</>
              )}
            </p>
          ) : null}
          {profile.shelvesVisible && (
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 whitespace-nowrap text-[13px] text-fg-2 min-[701px]:mt-2.5 min-[701px]:gap-x-5 min-[701px]:text-[14px]">
              <span><b className="num font-semibold text-fg">{counts.shelves.watched}</b> watched</span>
              <span><b className="num font-semibold text-fg">{counts.shelves.want_to_watch}</b> want to watch</span>
              <span><b className="num font-semibold text-fg">{counts.ratings}</b> {counts.ratings === 1 ? "rating" : "ratings"}</span>
            </p>
          )}
        </div>
        <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 min-[701px]:col-span-1">
          {self ? (
            <Link href="/settings" className="rounded-full border border-line-3 px-5 py-2.5 text-sm font-medium text-fg transition-colors hover:border-fg-3">
              Edit profile
            </Link>
          ) : (
            <>
              <PersonActions handle={profile.handle} state={profile.relation} muted={profile.relation === "friends" ? muted.has(profile.handle) : undefined} primary />
              <BlockButton handle={profile.handle} name={profile.name} />
            </>
          )}
        </div>
      </header>

      {(!profile.shelvesVisible || !profile.friendsVisible) && (
        <p className="mb-6 max-w-[60ch] text-[15px] leading-snug text-fg-3">{hiddenNote(profile)}</p>
      )}

      {perMedia && profile.shelvesVisible && (
        <nav aria-label="Movies or TV" className="mb-3 flex gap-2">
          {(["movie", "tv"] as const).map((m) => (
            <Link key={m} href={tabHref(tab, m)} aria-current={m === media ? "page" : undefined} className={`flex h-8 items-center rounded-full px-3.5 text-[13px] font-medium transition-colors ${m === media ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}>
              {m === "tv" ? "TV" : "Movies"}
            </Link>
          ))}
        </nav>
      )}
      <nav aria-label="Profile sections" className="pill-row fade-x no-scrollbar mb-6 flex gap-2 overflow-x-auto border-b border-line pb-3">
        <ScrollToCurrent />
        <ScrollFade />
        {visibleTabs.map((t) => (
          <Link
            key={t.id}
            href={tabHref(t.id)}
            aria-current={t.id === tab ? "page" : undefined}
            className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${t.id === tab ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
          >
            {t.label}
            <span className={`num text-[13px] ${t.id === tab ? "text-bg/70" : "text-fg-3"}`}>{count(t.id)}</span>
          </Link>
        ))}
      </nav>

      {tab === "lists" ? <ProfileLists profile={profile} /> : tab === "friends" ? <FriendsList profile={profile} friends={friends} shown={shown} muted={muted} /> : tab === "reviews" ? <Reviews profile={profile} viewerId={user.id} kind={reviewKind} counts={reviewCounts} /> : <Movies profile={profile} tab={tab} media={media} viewerId={user.id} thresholds={f} />}
    </>
  );
}

/** What this viewer can't see of the profile, and why. Friends of the owner see only what the owner shared; everyone else is pointed at "Add friend". */
function hiddenNote(p: ProfileView): string {
  const what = !p.shelvesVisible && !p.friendsVisible ? "shelves and friends" : !p.shelvesVisible ? "shelves" : "friends";
  const whose = what === "friends" ? "their friends list" : what === "shelves" ? "their shelves" : "their shelves and friends list";
  if (p.relation === "friends") return `${p.name} keeps ${whose} private.`;
  if (what === "shelves") return `Only friends can see ${p.name}’s shelves. Add them as a friend to see what they’re watching.`;
  return `Only friends can see ${p.name}’s ${what}. Add them as a friend to see more.`;
}

function Empty({ icon, title, text }: { icon: "bookmark" | "film"; title: string; text: string }) {
  const Icon = icon === "film" ? Film : Bookmark;
  return (
    <div className="mx-auto max-w-[460px] px-5 pb-12 pt-8 text-center text-fg-2">
      <Icon className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
      <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">{title}</h2>
      <p className="leading-normal">{text}</p>
    </div>
  );
}

async function Movies({ profile, tab, media, viewerId, thresholds }: { profile: ProfileView; tab: Exclude<TabId, "reviews" | "friends" | "lists">; media: MediaType; viewerId: string; thresholds: ReturnType<typeof parseFilters> }) {
  const shelf = TABS.find((t) => t.id === tab)!.shelf;
  // Authorization lives in getProfile (shelvesVisible); these reads are scoped to that person only if it is true.
  if (!profile.shelvesVisible) return null;
  const noteOf = (s: Shelf, e: { addedAt: Date; statusChangedAt: Date; watchedAt: Date | null; rating: number | null }) => {
    const rated = e.rating ? ` · ${fmtStars(e.rating)}★` : "";
    return s === "want_to_watch" ? `Added ${day(e.addedAt)}` : s === "watching" ? `Started ${day(e.statusChangedAt)}` : s === "stopped" ? `Stopped ${day(e.statusChangedAt)}${rated}` : `Watched ${day(e.watchedAt ?? e.statusChangedAt)}${rated}`;
  };
  type Card = { movie: MovieItem; show?: ShowItem; note: string };
  let cards: Card[];
  if (!shelf) cards = (await getProfileRatings(db, profile, thresholds, media)).map((e) => ({ movie: e.movie, show: e.show, note: `${fmtStars(e.rating)}★ · Rated ${day(e.ratedAt)}` }));
  else if (media === "tv") cards = (await getShowShelf(db, profile.id, shelf, thresholds)).map((e) => ({ movie: showAsMovie(e.show), show: e.show, note: noteOf(shelf, e) }));
  else cards = (await getShelf(db, profile.id, shelf, thresholds)).map((e) => ({ movie: e.movie, note: noteOf(shelf, e) }));
  // The bookmark on each card shows MY shelf for that title.
  const ids = cards.map((c) => c.movie.tmdbId);
  const mine: Record<number, ClientTitle> = keyStates(await getTitleStates(db, viewerId, ids, media).catch(() => ({})), media);
  const noun = media === "tv" ? "shows" : "movies";
  if (cards.length === 0) {
    return <Empty icon="bookmark" title={tab === "ratings" ? "No ratings yet" : `Nothing on ${SHELF_LABEL[shelf as Shelf]}`} text={profile.relation === "self" ? `Shelve and rate ${noun} and they’ll show up here.` : `${profile.name} hasn’t added anything here yet.`} />;
  }
  return (
    <TitlesProvider initial={mine} signedIn>
      <div className={GRID}>
        {cards.map((c, i) => (c.show ? <ShowCard key={c.movie.tmdbId} show={c.show} priority={i < 6} note={c.note} /> : <MovieCard key={c.movie.tmdbId} movie={c.movie} priority={i < 6} note={c.note} />))}
      </div>
    </TitlesProvider>
  );
}

/** Their lists that I may see: mine all; a friend's friends + public; anyone else's public. Link-only and private lists are never listed for others. */
async function ProfileLists({ profile }: { profile: ProfileView }) {
  const cards = await profileLists(db, profile.id, toRelation(profile.relation));
  if (cards.length === 0) return <Empty icon="film" title="No lists to show" text={profile.relation === "self" ? "Make a list from the Lists page or the “Add to list” button on any movie." : `${profile.name} hasn’t shared any lists with you yet.`} />;
  return (
    <ul className="max-w-[760px] divide-y divide-line border-y border-line">
      {cards.map((l) => (
        <ListRow key={l.slug} l={l} manage={profile.relation === "self"} />
      ))}
    </ul>
  );
}

/**
 * Their reviews I may read — movies, shows, seasons and episodes in one list, newest first, with the kind filter (`&kind=`), "Show more"
 * (`ReviewsList`) and, on my own profile, Edit / Delete. What I see follows each review's visibility and their rating settings
 * (`getVisibleReviewsForUser`).
 */
async function Reviews({ profile, viewerId, kind, counts }: { profile: ProfileView; viewerId: string; kind: ReviewKind; counts: Record<ReviewKind, number> }) {
  const self = profile.relation === "self";
  const [list, privacy] = await Promise.all([getVisibleReviewsForUser(db, viewerId, profile.id, { kind }), self ? getPrivacy(db, profile.id) : null]);
  const href = (k: ReviewKind) => `/u/${profile.handle}?tab=reviews${k === "all" ? "" : `&kind=${k}`}`;
  return (
    <div>
      <KindFilter current={kind} counts={counts} href={href} />
      <ReviewsList
        key={kind}
        initial={list.items.map(toRow)}
        hasMore={list.hasMore}
        kind={kind}
        handle={profile.handle}
        editable={self}
        defaultVisibility={privacy?.defaultReviewVisibility}
        empty={<Empty icon="film" title="No reviews to show" text={self ? "Write a review on any movie, show, season or episode page." : `${profile.name} hasn’t shared any reviews with you yet.`} />}
      />
    </div>
  );
}

/** Their friends (never me, never anyone blocked): mutual friends first, each with MY button for them. */
function FriendsList({ profile, friends, shown, muted }: { profile: ProfileView; friends: ProfileFriends; shown: number; muted: Set<string> }) {
  if (!profile.friendsVisible) return null;
  if (friends.people.length === 0) {
    return <Empty icon="film" title="No friends to show" text={profile.relation === "self" ? "Add friends from the Friends page and they’ll show up here." : `${profile.name} has no other friends on Matinee yet.`} />;
  }
  const next = Math.min(FRIENDS_MAX, shown + FRIENDS_PAGE);
  return (
    <div className="max-w-[720px]">
      {friends.mutual ? (
        <p className="mb-3 text-[13px] text-fg-3">
          <span className="num">{friends.mutual}</span> mutual {friends.mutual === 1 ? "friend" : "friends"}, listed first
        </p>
      ) : null}
      <ul className="divide-y divide-line border-y border-line">
        {friends.people.map((p) => (
          <li key={p.handle} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
            <PersonLink person={p} note={p.mutual ? "Mutual friend" : undefined} className="min-w-0 flex-1 basis-[200px]" />
            <PersonActions handle={p.handle} state={p.state} muted={p.state === "friends" ? muted.has(p.handle) : undefined} />
          </li>
        ))}
      </ul>
      {friends.hasMore && shown < FRIENDS_MAX && (
        <Link href={`/u/${profile.handle}?tab=friends&n=${next}`} scroll={false} className="mt-5 inline-flex h-10 items-center rounded-full border border-line-3 px-5 text-sm font-medium text-fg transition-colors hover:border-fg-3">
          Show more
        </Link>
      )}
    </div>
  );
}
