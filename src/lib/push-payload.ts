/**
 * What a web push says, one pure function over the notification the bell shows (`NotificationItem`, which already has the current names and
 * the privacy filters applied). Nothing here that the notification itself doesn't show; no review text, no ids of other people.
 * Copy matches the Notifications page. No server imports (tested without a database).
 */
import { departureHref, departureParts, departurePushBody } from "./departures";
import { friendReviewText, entryName } from "./friend-review";
import type { NotificationItem } from "./notifications";
import { tvNotificationText } from "./tv-tracking";
import { tvNotificationHref } from "./tv-ui";

export type PushPayload = {
  title: string;
  body: string;
  /** Same-origin path the click opens. */
  url: string;
  /**
   * The notification this push is about: the service worker marks it read (POST /api/notifications/read) when it is tapped, before opening `url`.
   * Absent for the summary push ("You have 5 new notifications": opens /notifications, which marks everything read) and the test push.
   */
  id?: string;
  /** Replaces an earlier notification with the same tag (a bundle that grew replaces itself). */
  tag: string;
  icon: string;
  badge: string;
  /** Unread count after this one, for the app badge (set by the sender when it knows). */
  unread?: number;
};

export const PUSH_ICON = "/icons/icon-192.png";
export const PUSH_BADGE = "/icons/badge-96.png";
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const UNKNOWN_MOVIE = "A movie on your list";
const dot = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);

/** Title + body for one notification (`today` only matters for the year of an announced date). */
export function pushPayload(n: NotificationItem, today?: string): PushPayload {
  const make = (title: string, body: string, url: string): PushPayload => ({ title: clip(title, 80), body: clip(body, 160), url, id: n.id, tag: `matinee-${n.id}`, icon: PUSH_ICON, badge: PUSH_BADGE });
  switch (n.type) {
    case "now_streaming": {
      const where = n.payload.services.slice(0, 3).join(", ");
      const more = n.payload.services.length - 3;
      return make(n.payload.title ?? UNKNOWN_MOVIE, `Now streaming${where ? ` on ${where}${more > 0 ? ` +${more}` : ""}` : ""}.`, n.tmdbId ? `/movie/${n.tmdbId}` : "/");
    }
    case "now_in_theaters":
      return make(n.payload.title ?? UNKNOWN_MOVIE, "Now in theaters.", n.tmdbId ? `/movie/${n.tmdbId}` : "/theaters");
    case "tv_new_episodes":
    case "tv_season_premiere":
    case "tv_season_announced":
    case "tv_on_your_services": {
      const text = tvNotificationText(n as Parameters<typeof tvNotificationText>[0], today);
      const name = n.payload.showName;
      let rest = text.startsWith(name) ? text.slice(name.length) : text;
      rest = rest.startsWith(": ") ? rest.slice(2) : rest.startsWith(" is now ") ? `Now ${rest.slice(" is now ".length)}` : rest;
      return make(name, dot(cap(rest.trim())), tvNotificationHref(n));
    }
    case "departure_soon":
      return make(departureParts(n.payload, today)[0], departurePushBody(n.payload, today), departureHref(n.payload.mediaType, n.tmdbId));
    case "friend_review": {
      const { lead, rest } = friendReviewText(n.authors.map((a) => a.name), n.entries.map((e) => ({ name: entryName(e), rating: e.rating })));
      return make("Friends’ reviews", `${lead}${rest}`, n.entries.length === 1 ? n.entries[0].href : "/friends");
    }
    case "friend_request":
      return make("Friend request", `${n.actor.name} sent you a friend request.`, "/friends?tab=requests");
    case "friend_accepted":
      return make("Friend request accepted", `${n.actor.name} accepted your friend request.`, `/u/${n.actor.handle}`);
    case "list_joined":
      return make(n.list.name, `${n.actor.name} joined your list.`, `/l/${n.list.slug}`);
    case "list_invited":
      return make(n.list.name, `${n.actor.name} shared a list with you.`, `/l/${n.list.slug}`);
    case "view_invited":
      return make(n.view.name, `${n.actor.name} shared a smart list with you.`, `/v/${n.view.id}`);
    case "list_items_added":
      return make(n.list.name, `${n.actor.name} added ${n.count === 1 ? "a movie" : `${n.count} movies`}.`, `/l/${n.list.slug}`);
  }
}

/** The payload of "Send test notification". */
export function testPayload(): PushPayload {
  return { title: "Matinee", body: "Notifications are working on this device.", url: "/settings/notifications", tag: "matinee-test", icon: PUSH_ICON, badge: PUSH_BADGE };
}
