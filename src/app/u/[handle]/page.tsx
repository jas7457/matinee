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
import { CardSkeleton, GRID } from "@/components/movie-card";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { PersonLink } from "@/components/social/person-row";
import { BlockButton, PersonActions } from "@/components/social/person-actions";
import { ActivityBrowser, loadShelves } from "@/components/activity/activity-browser";
import type { Shelf } from "@/lib/shelves";
import { ScrollToCurrent } from "@/components/scroll-to-current";
import { ScrollFade } from "@/components/scroll-fade";
import { profileListCount, profileLists } from "@/lib/lists";
import { profileSmartListCount, profileSmartLists } from "@/lib/shared-views";
import { SharedViewRows } from "@/components/smart-list/shared-view-rows";
import { mutedHandles, toRelation } from "@/lib/friends";
import { activityCounts } from "@/lib/activity-view";
import { profileActivityParams, profileBase, profileRatingsHref, profileShelfHref, profileTab, type ProfileTabId } from "@/lib/profile-activity";
import { KindFilter } from "@/components/reviews/kind-filter";
import { ReviewsList } from "@/components/reviews/reviews-list";
import { getPrivacy } from "@/lib/profile";
import { parseReviewKind, toRow, type ReviewKind } from "@/lib/review-rows";
import { countVisibleReviews, getVisibleReviewsForUser } from "@/lib/tv-reviews";
import { FRIENDS_MAX, FRIENDS_PAGE, getProfile, getProfileCounts, getProfileFriends, type ProfileCounts, type ProfileFriends, type ProfileView } from "@/lib/social-queries";
import { getDefaults } from "@/lib/user-prefs";
import { getCountry } from "@/lib/country-db";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { REVIEWS_HIDDEN_TEXT } from "@/lib/hide-ratings";
import { HANDLE_RE } from "@/lib/validation";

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

const TABS: { id: ProfileTabId; label: string }[] = [
  { id: "shelves", label: "Shelves" },
  { id: "reviews", label: "Reviews" },
  { id: "friends", label: "Friends" },
  { id: "lists", label: "Lists" },
];
type TabId = ProfileTabId;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Profile({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { handle: raw } = await params;
  const handle = decodeURIComponent(raw).toLowerCase();
  // Profiles are for signed-in people only (the invite link works: sign in, then you land back here).
  const [{ prefs, user }, hide, country] = await Promise.all([getDefaults(), getHideRatings(), getCountry()]);
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/u/${handle}`)}`);
  if (!HANDLE_RE.test(handle)) notFound();
  // Missing, or blocked either way: the same 404.
  const profile = await getProfile(db, user.id, handle);
  if (!profile) notFound();

  const sp = await searchParams;
  const self = profile.relation === "self";
  // "Hide ratings": on somebody else's profile there are no stars and no reviews (their Reviews tab says so); mine stay mine.
  const starsHidden = hide && !self;
  const visibleTabs = TABS.filter((t) => (t.id === "shelves" ? profile.shelvesVisible : t.id === "friends" ? profile.friendsVisible : true));
  // Old links: `?tab=watched` is Shelves on the Watched shelf, `?tab=ratings` the Ratings shortcut (Watched + Rated).
  const tab = profileTab(sp, visibleTabs.map((t) => t.id), profile.shelvesVisible);
  const activity = profileActivityParams(sp, self, hide);
  // `n` is the friends list's page size only on the Friends tab (on Shelves it is the activity browser's own `n`).
  const shown = tab === "friends" ? Math.min(FRIENDS_MAX, Math.max(FRIENDS_PAGE, Math.floor(Number(one(sp.n))) || FRIENDS_PAGE)) : FRIENDS_PAGE;
  const onShelves = tab === "shelves" && profile.shelvesVisible;
  // Shelves tab: ONE read of their titles feeds the header counts, the pills and the grid; other tabs count with the same rules in SQL.
  const [rows, headCounts, friends, listCount, reviewCounts] = await Promise.all([
    onShelves ? loadShelves({ viewerId: user.id, ownerId: profile.id, prefs, params: activity, country, hideRatings: hide }) : null,
    !onShelves && profile.shelvesVisible ? getProfileCounts(db, profile) : null,
    getProfileFriends(db, user.id, profile, shown),
    // The Lists tab holds the lists and (for somebody else's profile; mine are in Library) their shared smart lists: the count is both.
    Promise.all([profileListCount(db, profile.id, toRelation(profile.relation)), self ? 0 : profileSmartListCount(db, profile.id, toRelation(profile.relation))]).then(([a, b]) => a + b),
    countVisibleReviews(db, user.id, profile.id),
  ]);
  const counts: ProfileCounts = rows ? (({ shelves, rated }) => ({ shelves, ratings: rated }))(activityCounts(rows, "all")) : (headCounts ?? { shelves: { want_to_watch: 0, watching: 0, watched: 0, stopped: 0 }, ratings: 0 });
  const muted = await mutedHandles(db, user.id);
  const tabHref = (id: TabId) => (id === "shelves" ? `/u/${profile.handle}` : `/u/${profile.handle}?tab=${id}`);
  const reviewKind = parseReviewKind(sp.kind);
  const count = (id: TabId) => (id === "lists" ? listCount : id === "friends" ? (friends.total ?? 0) : id === "reviews" ? (starsHidden ? null : reviewCounts.all) : null);
  const ratingsHref = profileRatingsHref(profile.handle);
  const shelfHref = (shelf: Shelf) => profileShelfHref(profile.handle, shelf);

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
              <Link href={shelfHref("watched")} className="hover:text-fg"><b className="num font-semibold text-fg">{counts.shelves.watched}</b> watched</Link>
              <Link href={shelfHref("want_to_watch")} className="hover:text-fg"><b className="num font-semibold text-fg">{counts.shelves.want_to_watch}</b> want to watch</Link>
              {/* The Ratings shortcut: Watched + Rated by date rated, on any shelf, so this number is what that list holds. */}
              {!starsHidden && <Link href={ratingsHref} className="hover:text-fg"><b className="num font-semibold text-fg">{counts.ratings}</b> {counts.ratings === 1 ? "rating" : "ratings"}</Link>}
            </p>
          )}
        </div>
        <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 min-[701px]:col-span-1">
          {self ? (
            <Link href="/settings/account" className="rounded-full border border-line-3 px-5 py-2.5 text-sm font-medium text-fg transition-colors hover:border-fg-3">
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

      <nav aria-label="Profile sections" className="pill-row fade-x no-scrollbar mb-6 flex gap-2 overflow-x-auto border-b border-line pb-3">
        <ScrollToCurrent />
        <ScrollFade />
        {visibleTabs.map((t) => {
          const n = count(t.id);
          return (
            <Link
              key={t.id}
              href={tabHref(t.id)}
              aria-current={t.id === tab ? "page" : undefined}
              className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${t.id === tab ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
            >
              {t.label}
              {n !== null && <span className={`num text-[13px] ${t.id === tab ? "text-bg/70" : "text-fg-3"}`}>{n}</span>}
            </Link>
          );
        })}
      </nav>

      {tab === "lists" ? (
        <ProfileLists profile={profile} hideRatings={hide} />
      ) : tab === "friends" ? (
        <FriendsList profile={profile} friends={friends} shown={shown} muted={muted} />
      ) : tab === "reviews" ? (
        starsHidden ? <p className="max-w-[60ch] py-6 text-[15px] text-fg-3">{REVIEWS_HIDDEN_TEXT}</p> : <Reviews profile={profile} viewerId={user.id} kind={reviewKind} counts={reviewCounts} />
      ) : (
        // Authorization lives in getProfile (shelvesVisible), and again in loadActivity (it derives the relation itself): nothing is read unless allowed.
        <ActivityBrowser rows={rows ?? []} ownerId={profile.id} ownerName={profile.name} viewerId={user.id} prefs={prefs} params={activity} base={profileBase(profile.handle)} country={country} hideRatings={hide} />
      )}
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

/** Their lists that I may see: mine all; a friend's friends + public; anyone else's public. Link-only and private lists are never listed for others. */
async function ProfileLists({ profile, hideRatings }: { profile: ProfileView; hideRatings: boolean }) {
  const rel = toRelation(profile.relation);
  // Smart lists they shared (public, and friends-only for friends) sit under their lists. On my own profile they are in Library → Smart lists.
  const [cards, smart] = await Promise.all([profileLists(db, profile.id, rel), rel === "self" ? Promise.resolve(null) : profileSmartLists(db, profile.id, rel)]);
  if (cards.length === 0 && !smart?.views.length) return <Empty icon="film" title="No lists to show" text={profile.relation === "self" ? "Make a list from the Lists page or the “Add to list” button on any movie." : `${profile.name} hasn’t shared any lists with you yet.`} />;
  return (
    <div className="max-w-[760px] space-y-8">
      {cards.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {cards.map((l) => (
            <ListRow key={l.slug} l={l} manage={profile.relation === "self"} />
          ))}
        </ul>
      )}
      {smart && smart.views.length > 0 && (
        <div>
          <h3 className="mb-1 text-[15px] font-semibold text-[var(--heading)]">Smart lists</h3>
          <SharedViewRows hideRatings={hideRatings} items={smart.views.map((view) => ({ view, owner: { handle: profile.handle, name: profile.name, image: null }, ownerServices: smart.ownerServices }))} />
        </div>
      )}
    </div>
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
