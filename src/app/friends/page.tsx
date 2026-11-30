import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { User } from "@/components/icons";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ActivityList } from "@/components/social/activity-list";
import { InviteLink } from "@/components/social/invite-link";
import { PeopleSearch } from "@/components/social/people-search";
import { PersonActions } from "@/components/social/person-actions";
import { PersonLink } from "@/components/social/person-row";
import { listFriends, listIncoming, listOutgoing, mutedHandles, type Person, type RelState } from "@/lib/friends";
import { ensureHandle } from "@/lib/profile";
import { getSessionUser } from "@/lib/session";
import { ScrollToCurrent } from "@/components/scroll-to-current";
import { ScrollFade } from "@/components/scroll-fade";
import { getActivity } from "@/lib/social-queries";
import { getHideRatings } from "@/lib/hide-ratings-db";

export const metadata: Metadata = { title: "Friends · Matinee" };

const TABS = [
  { id: "activity", label: "Activity" },
  { id: "friends", label: "Friends" },
  { id: "requests", label: "Requests" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function FriendsPage({ searchParams }: PageProps<"/friends">) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-10">
        <h1 className="mb-5 mt-4 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:mt-6 min-[701px]:text-[30px]">Friends</h1>
        <Suspense fallback={<div className="skeleton h-40 max-w-[720px] rounded-2xl" />}>
          <Body searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Body({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=/friends");
  const sp = await searchParams;
  const tab: Tab = TABS.find((t) => t.id === one(sp.tab))?.id ?? "activity";
  const page = Math.min(50, Math.max(1, Math.floor(Number(one(sp.page))) || 1));

  const [handle, friends, incoming, outgoing, muted] = await Promise.all([
    ensureHandle(db, user.id, user.name),
    listFriends(db, user.id),
    listIncoming(db, user.id),
    listOutgoing(db, user.id),
    mutedHandles(db, user.id),
  ]);
  const counts: Record<Tab, number | null> = { activity: null, friends: friends.length, requests: incoming.length || null };

  return (
    <>
      <div className="mb-8 space-y-4">
        <PeopleSearch />
        <InviteLink handle={handle} />
      </div>
      <nav aria-label="Friends sections" className="pill-row fade-x no-scrollbar mb-6 flex gap-2 overflow-x-auto border-b border-line pb-3">
        <ScrollToCurrent />
        <ScrollFade />
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "activity" ? "/friends" : `/friends?tab=${t.id}`}
            aria-current={t.id === tab ? "page" : undefined}
            className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${t.id === tab ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
          >
            {t.label}
            {counts[t.id] !== null && (
              <span className={`num text-[13px] ${t.id === tab ? "text-bg/70" : t.id === "requests" ? "text-accent" : "text-fg-3"}`}>{counts[t.id]}</span>
            )}
          </Link>
        ))}
      </nav>
      {tab === "activity" && <Activity userId={user.id} page={page} hasFriends={friends.length > 0} />}
      {tab === "friends" && <PeopleList people={friends} state="friends" muted={muted} empty="No friends yet. Search above, or share your invite link." />}
      {tab === "requests" && (
        <div className="space-y-10">
          <section aria-label="Incoming requests">
            <h2 className="mb-3 text-[17px] font-semibold">Received</h2>
            <PeopleList people={incoming} state="incoming" empty="No requests waiting." />
          </section>
          {outgoing.length > 0 && (
            <section aria-label="Sent requests">
              <h2 className="mb-3 text-[17px] font-semibold">Sent</h2>
              <PeopleList people={outgoing} state="outgoing" empty="" />
            </section>
          )}
        </div>
      )}
    </>
  );
}

/** `muted` (the handles I muted) turns on Mute / Unmute next to each friend. */
function PeopleList({ people, state, empty, muted }: { people: Person[]; state: RelState; empty: string; muted?: Set<string> }) {
  if (people.length === 0) return <p className="py-6 text-[15px] text-fg-3">{empty}</p>;
  return (
    <ul className="max-w-[720px] divide-y divide-line border-y border-line">
      {people.map((p) => (
        <li key={p.handle} className="flex items-center justify-between gap-3 py-3">
          <PersonLink person={p} />
          <PersonActions handle={p.handle} state={state} muted={muted ? muted.has(p.handle) : undefined} />
        </li>
      ))}
    </ul>
  );
}

async function Activity({ userId, page, hasFriends }: { userId: string; page: number; hasFriends: boolean }) {
  const { items, hasMore } = await getActivity(db, userId, page, new Date(), { hideRatings: await getHideRatings() });
  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-[460px] px-5 pb-10 pt-8 text-center text-fg-2">
        <User className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
        <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">{hasFriends ? "Nothing new lately" : "No friends yet"}</h2>
        <p className="leading-normal">{hasFriends ? "When your friends shelve, rate or review movies, you’ll see it here for 30 days." : "Find people above, or share your invite link. Their shelves, ratings and reviews show up here."}</p>
      </div>
    );
  }
  return (
    <>
      <ActivityList items={items} />
      <div className="mt-6 flex max-w-[720px] items-center gap-5 text-sm">
        {page > 1 && (
          <Link href={page === 2 ? "/friends" : `/friends?page=${page - 1}`} className="hit press btn btn-text h-9">
            Newer
          </Link>
        )}
        {hasMore && (
          <Link href={`/friends?page=${page + 1}`} className="hit press btn btn-text h-9">
            Older
          </Link>
        )}
      </div>
    </>
  );
}
