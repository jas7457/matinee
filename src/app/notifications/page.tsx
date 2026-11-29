import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { Avatar } from "@/components/account/account-menu";
import { NotificationsMarker } from "@/components/account/notifications-marker";
import { Bell } from "@/components/icons";
import { Poster } from "@/components/poster";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { departureHref, departureParts } from "@/lib/departures";
import { agoLabel } from "@/lib/format";
import { entryName, friendReviewText } from "@/lib/friend-review";
import { listNotifications } from "@/lib/notifications";
import { getSessionUser } from "@/lib/session";
import { tvNotificationText } from "@/lib/tv-tracking";
import { splitShowName, tvNotificationHref } from "@/lib/tv-ui";

export const metadata: Metadata = { title: "Notifications · Matinee" };

export default function NotificationsPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-10">
        <div className="mb-6 mt-4 flex max-w-[720px] items-end justify-between gap-4 min-[701px]:mt-6">
          <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">Notifications</h1>
          <Link href="/settings/notifications" className="pb-1 text-sm text-fg-3 transition-colors hover:text-fg">
            Notification settings
          </Link>
        </div>
        <Suspense fallback={<div className="skeleton h-24 max-w-[720px] rounded-2xl" />}>
          <List />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function List() {
  await connection();
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=/notifications");
  const items = await listNotifications(db, user.id);
  const unread = items.filter((n) => !n.read).length;

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-[460px] px-5 pb-16 pt-14 text-center text-fg-2">
        <Bell className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
        <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Nothing yet</h2>
        <p className="mb-6 leading-normal">Save a movie that isn’t out yet, and we’ll tell you here the day it opens in theaters and the day it starts streaming. Follow a show and we’ll tell you about new episodes and seasons. Friend requests, friends’ reviews and list activity show up here too.</p>
        <div className="flex items-center justify-center gap-3">
          <Link href="/" className="btn btn-primary">
            Find a movie
          </Link>
          <Link href="/tv" className="btn btn-text">
            Find a show
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <NotificationsMarker unread={unread} />
      <ul className="max-w-[720px] divide-y divide-line border-y border-line">
        {items.map((n) => {
          if (n.type === "view_invited") {
            return (
              <li key={n.id}>
                <Link href={`/v/${n.view.id}`} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                  <Avatar name={n.actor.name} image={n.actor.image} className="size-12 text-base" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">
                      <b className="font-semibold">{n.actor.name}</b> shared the smart list <b className="font-semibold">{n.view.name}</b> with you.
                    </span>
                    <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                  </span>
                  {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
                </Link>
              </li>
            );
          }
          if (n.type === "list_joined" || n.type === "list_items_added" || n.type === "list_invited") {
            return (
              <li key={n.id}>
                <Link href={`/l/${n.list.slug}`} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                  <Avatar name={n.actor.name} image={n.actor.image} className="size-12 text-base" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">
                      <b className="font-semibold">{n.actor.name}</b>{" "}
                      {n.type === "list_invited" ? (
                        <>shared the list <b className="font-semibold">{n.list.name}</b> with you.</>
                      ) : n.type === "list_joined" ? (
                        <>joined your list <b className="font-semibold">{n.list.name}</b>.</>
                      ) : (
                        <>added {n.count === 1 ? "a movie" : `${n.count} movies`} to <b className="font-semibold">{n.list.name}</b>.</>
                      )}
                    </span>
                    <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                  </span>
                  {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
                </Link>
              </li>
            );
          }
          // Friends' reviews: one row a day, "Sarah and 2 others posted reviews: …" (the people in bold), the latest author's avatar.
          if (n.type === "friend_review") {
            const { lead, rest } = friendReviewText(n.authors.map((a) => a.name), n.entries.map((e) => ({ name: entryName(e), rating: e.rating })));
            return (
              <li key={n.id}>
                <Link href={n.entries.length === 1 ? n.entries[0].href : "/friends"} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                  <Avatar name={n.authors[0].name} image={n.authors[0].image} className="size-12 text-base" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">
                      <b className="font-semibold">{lead}</b>
                      {rest}
                    </span>
                    <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                  </span>
                  {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
                </Link>
              </li>
            );
          }
          // TV: poster, the line from tvNotificationText with the show in bold (like a movie title), a link to the show on the season it is about.
          if (n.type === "tv_new_episodes" || n.type === "tv_season_premiere" || n.type === "tv_season_announced" || n.type === "tv_on_your_services") {
            const [name, rest] = splitShowName(tvNotificationText(n as Parameters<typeof tvNotificationText>[0]), n.payload.showName);
            return (
              <li key={n.id}>
                <Link href={tvNotificationHref(n)} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                  <span className="relative h-[72px] w-12 shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10">
                    <Poster title={n.payload.showName} posterPath={n.payload.posterPath} size="w185" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">
                      {name && <b className="font-semibold">{name}</b>}
                      {rest}.
                    </span>
                    <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                  </span>
                  {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
                </Link>
              </li>
            );
          }
          // Leaving soon: poster, "Title leaves Netflix Fri, Dec 12.", a link to the title.
          if (n.type === "departure_soon") {
            const [name, rest] = departureParts(n.payload);
            return (
              <li key={n.id}>
                <Link href={departureHref(n.payload.mediaType, n.tmdbId)} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                  <span className="relative h-[72px] w-12 shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10">
                    <Poster title={n.payload.title ?? "Title"} posterPath={n.payload.posterPath} size="w185" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">
                      {n.payload.title ? <b className="font-semibold">{name}</b> : name}
                      {rest}
                    </span>
                    <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                  </span>
                  {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
                </Link>
              </li>
            );
          }
          if (n.type !== "now_streaming" && n.type !== "now_in_theaters") {
            const who = <b className="font-semibold">{n.actor.name}</b>;
            return (
              <li key={n.id}>
                <Link href={n.type === "friend_request" ? "/friends?tab=requests" : `/u/${n.actor.handle}`} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                  <Avatar name={n.actor.name} image={n.actor.image} className="size-12 text-base" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">{n.type === "friend_request" ? <>{who} sent you a friend request.</> : <>{who} accepted your friend request.</>}</span>
                    <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                  </span>
                  {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
                </Link>
              </li>
            );
          }
          if (n.type === "now_in_theaters") {
            return (
              <li key={n.id}>
                <Link href={n.tmdbId ? `/movie/${n.tmdbId}` : "/theaters"} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                  <span className="relative h-[72px] w-12 shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10">
                    <Poster title={n.payload.title ?? "Movie"} posterPath={n.payload.posterPath} size="w185" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">
                      {n.payload.title ? <b className="font-semibold">{n.payload.title}</b> : "A movie on your list"} is now in theaters.
                    </span>
                    <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                  </span>
                  {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
                </Link>
              </li>
            );
          }
          const where = n.payload.services.slice(0, 3).join(", ");
          const more = n.payload.services.length - 3;
          return (
            <li key={n.id}>
              <Link href={n.tmdbId ? `/movie/${n.tmdbId}` : "/"} className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.03]">
                <span className="relative h-[72px] w-12 shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10">
                  <Poster title={n.payload.title ?? "Movie"} posterPath={n.payload.posterPath} size="w185" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-snug">
                    {n.payload.title ? <b className="font-semibold">{n.payload.title}</b> : "A movie on your list"} is now streaming{where ? ` on ${where}${more > 0 ? ` +${more}` : ""}` : ""}.
                  </span>
                  <span className="mt-1 block text-[13px] text-fg-3">{agoLabel(n.createdAt)}</span>
                </span>
                {!n.read && <i aria-label="Unread" className="size-2 shrink-0 rounded-full bg-accent not-italic" />}
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
