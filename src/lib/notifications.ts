// No `server-only`: the sync jobs (plain Node) build push payloads from these rows too. It only reads through the `db` it is given.
import { and, desc, eq, inArray, isNotNull, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";

import { serviceLabel } from "./departures";
import { entryLabel } from "./friend-review";
import { loadHideRatings } from "./hide-ratings-load";
import { canSee, safeImage, type Visibility } from "./social";
import { UNKNOWN_SHOW_NAME, type TvResolved } from "./tv-tracking";

const { notifications, user, userSettings, lists, listInvites, savedViews, savedViewInvites, movies, shows, services } = schema;

/** Series alerts were removed: old rows stay in the table but are neither listed, counted nor pushed. */
const REMOVED_TYPES = ["series_new_part", "series_part_arrived"] as const;
const visible = notInArray(notifications.type, [...REMOVED_TYPES]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** Accepted friends and nobody blocked either way (`a` and `b` are SQL values: user ids or columns). One definition for the list invitations. */
const friendsNoBlock = (a: SQL | string, b: SQL | string) =>
  sql`(exists (select 1 from friendships f where f.status = 'accepted' and ((f.requester_id = ${a} and f.addressee_id = ${b}) or (f.addressee_id = ${a} and f.requester_id = ${b}))) and not exists (select 1 from user_blocks bk where (bk.blocker_id = ${a} and bk.blocked_id = ${b}) or (bk.blocker_id = ${b} and bk.blocked_id = ${a})))`;

/**
 * Which rows `listNotifications` would show for the list types, as SQL on `notifications` (so the unread count and the app badge never count
 * what the page hides): the list still exists and is the user's (joined / added), or, for an invitation, the invite stands (the list is still
 * "Specific friends", the invite row exists, still friends with the owner, nobody blocked anybody).
 */
const listRowVisible = sql`(${notifications.type} not in ('list_joined', 'list_items_added', 'list_invited') or exists (
  select 1 from lists l where l.slug = ${notifications.payload}->>'slug' and (
    (${notifications.type} <> 'list_invited' and l.owner_id = ${notifications.userId})
    or (${notifications.type} = 'list_invited' and l.visibility = 'invited'
      and exists (select 1 from list_invites li where li.list_id = l.id and li.user_id = ${notifications.userId})
      and ${friendsNoBlock(sql`${notifications.userId}`, sql`l.owner_id`)})
  )))`;

/** The same for `view_invited` (a smart list shared with "Specific friends"): the invite stands, the smart list is still shared that way, we're still friends, nobody blocked anybody. */
const viewRowVisible = sql`(${notifications.type} <> 'view_invited' or exists (
  select 1 from saved_views v where v.id = (case when ${notifications.payload}->>'viewId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (${notifications.payload}->>'viewId')::uuid end) and v.visibility = 'invited'
    and exists (select 1 from saved_view_invites si where si.view_id = v.id and si.user_id = ${notifications.userId})
    and ${friendsNoBlock(sql`${notifications.userId}`, sql`v.user_id`)}))`;

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), visible, listRowVisible, viewRowVisible));
  return r?.n ?? 0;
}

export type FriendActor = { handle: string; name: string; image: string | null };
/** One review of a `friend_review` bundle, as the page shows it (newest first). `rating` only when its author lets friends see ratings. */
export type FriendReviewLine = { kind: schema.FriendReviewEntry["kind"]; /** The title's CURRENT name (an old entry's copy when the title is gone; null = unknown). */ title: string | null; /** "Season 3" / "S3 E7", from the numbers. */ label: string | null; posterPath: string | null; rating: number | null; href: string; author: FriendActor };
/** A movie notification's payload with the movie's CURRENT title and poster filled in (`title` null = we no longer hold the movie and an old row has no copy). */
export type MovieResolved = { services: string[]; title: string | null; posterPath: string | null };
/** A departure_soon payload with the title's CURRENT name and poster and the service's name (`title` null = we no longer hold the title). */
export type DepartureResolved = { mediaType: schema.MediaType; service: string; serviceName: string; date: string; title: string | null; posterPath: string | null };
export type NotificationItem = { id: string; tmdbId: number | null; createdAt: Date; read: boolean } & (
  | { type: "now_streaming"; payload: MovieResolved }
  | { type: "now_in_theaters"; payload: Omit<MovieResolved, "services"> }
  | { type: "tv_new_episodes"; payload: TvResolved<schema.TvDropPayload> }
  | { type: "tv_season_premiere"; payload: TvResolved<schema.TvDropPayload> }
  | { type: "tv_season_announced"; payload: TvResolved<schema.TvSeasonPayload> }
  | { type: "tv_on_your_services"; payload: TvResolved<schema.TvServicesPayload> }
  | { type: "departure_soon"; payload: DepartureResolved }
  | { type: "friend_review"; /** Newest first; only authors who are still friends, not blocked, not muted. */ entries: FriendReviewLine[]; /** Distinct authors, the latest first. */ authors: FriendActor[] }
  | { type: "friend_request" | "friend_accepted"; /** Their CURRENT handle and name. */ actor: FriendActor }
  | { type: "view_invited"; actor: FriendActor; /** The smart list's CURRENT name (id: the page is /v/<id>). */ view: { id: string; name: string } }
  | { type: "list_joined" | "list_items_added" | "list_invited"; actor: FriendActor; /** The list's CURRENT name. */ list: { slug: string; name: string }; /** Movies added (list_items_added). */ count: number }
);

/** The user's notifications, newest first. `ids` limits it to those rows (the push sender renders just what it is about to send, with the same privacy filters). */
export async function listNotifications(db: Db, userId: string, limit = 50, ids?: string[]): Promise<NotificationItem[]> {
  if (ids && ids.length === 0) return [];
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), visible, listRowVisible, viewRowVisible, ids ? inArray(notifications.id, ids) : undefined))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
  // Friend notifications show who did it with their current handle and name (resolved here; deleted users drop out).
  const isList = (t: string) => t === "list_joined" || t === "list_items_added" || t === "list_invited";
  const actorIds = [...new Set(rows.filter((r) => r.type === "friend_request" || r.type === "friend_accepted" || r.type === "view_invited" || isList(r.type)).map((r) => (r.payload as schema.FriendPayload).userId))];
  const actors = new Map<string, FriendActor>();
  if (actorIds.length) {
    const found = await db
      .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle })
      .from(user)
      .innerJoin(userSettings, eq(userSettings.userId, user.id))
      .where(inArray(user.id, actorIds));
    for (const a of found) if (a.handle) actors.set(a.id, { handle: a.handle, name: a.name, image: safeImage(a.image) });
  }
  // List notifications show the list's current name (a deleted list drops out). A joined / added notification goes to the list's owner, hence
  // the owner filter; an invitation goes to the invited friend and only counts while the invite stands (the list is still "Specific friends",
  // a revoked or ended invite, an ended friendship or a block drops out, so a person who lost access never gets a link to a dead page).
  const slugsOf = (inv: boolean) => [...new Set(rows.filter((r) => isList(r.type) && (r.type === "list_invited") === inv).map((r) => (r.payload as schema.ListPayload).slug))];
  const [ownSlugs, inviteSlugs] = [slugsOf(false), slugsOf(true)];
  const listNames = new Map<string, string>();
  if (ownSlugs.length) for (const l of await db.select({ slug: lists.slug, name: lists.name }).from(lists).where(and(inArray(lists.slug, ownSlugs), eq(lists.ownerId, userId)))) listNames.set(l.slug, l.name);
  const invitedNames = new Map<string, string>();
  if (inviteSlugs.length) {
    const found = await db
      .select({ slug: lists.slug, name: lists.name })
      .from(listInvites)
      .innerJoin(lists, eq(lists.id, listInvites.listId))
      .where(and(eq(listInvites.userId, userId), eq(lists.visibility, "invited"), inArray(lists.slug, inviteSlugs), friendsNoBlock(userId, sql`${lists.ownerId}`)));
    for (const l of found) invitedNames.set(l.slug, l.name);
  }
  // Smart-list invitations: the smart list's current name, only while the invite stands (same rules as a list's).
  const viewIds = [...new Set(rows.filter((r) => r.type === "view_invited").map((r) => (r.payload as schema.ViewPayload).viewId))];
  const viewNames = new Map<string, string>();
  if (viewIds.length) {
    const found = await db
      .select({ id: savedViews.id, name: savedViews.name })
      .from(savedViewInvites)
      .innerJoin(savedViews, eq(savedViews.id, savedViewInvites.viewId))
      .where(and(eq(savedViewInvites.userId, userId), eq(savedViews.visibility, "invited"), inArray(savedViews.id, viewIds), friendsNoBlock(userId, sql`${savedViews.userId}`)));
    for (const v of found) viewNames.set(v.id, v.name);
  }
  // Friends' review bundles: who is still allowed to appear (friend, not blocked either way, not muted by me), with their current names.
  const reviewIds = [...new Set(rows.filter((r) => r.type === "friend_review").flatMap((r) => ((r.payload as schema.FriendReviewPayload).entries ?? []).map((e) => e.userId)))];
  const reviewAuthors = new Map<string, FriendActor & { shelves: Visibility }>();
  if (reviewIds.length) {
    const found = await db
      .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle, shelves: userSettings.shelvesVisibility })
      .from(user)
      .innerJoin(userSettings, eq(userSettings.userId, user.id))
      .where(
        and(
          inArray(user.id, reviewIds),
          isNotNull(userSettings.handle),
          sql`exists (select 1 from friendships f where f.status = 'accepted' and ((f.requester_id = ${userId} and f.addressee_id = ${user.id}) or (f.addressee_id = ${userId} and f.requester_id = ${user.id})))`,
          sql`not exists (select 1 from user_blocks b where (b.blocker_id = ${userId} and b.blocked_id = ${user.id}) or (b.blocked_id = ${userId} and b.blocker_id = ${user.id}))`,
          sql`not exists (select 1 from user_mutes m where m.user_id = ${userId} and m.muted_user_id = ${user.id})`,
        ),
      );
    for (const a of found) reviewAuthors.set(a.id, { handle: a.handle!, name: a.name, image: safeImage(a.image), shelves: a.shelves });
  }
  // Titles: the CURRENT name and poster, looked up by id (one batched query per media type). Notifications store no TMDB data; old rows still have a copy, used only when the title is gone.
  const movieTypes = (t: string) => t === "now_streaming" || t === "now_in_theaters";
  const tvTypes = (t: string) => t === "tv_new_episodes" || t === "tv_season_premiere" || t === "tv_season_announced" || t === "tv_on_your_services";
  // "Hide ratings": a friend's review stays a notification ("Sam reviewed Dune") but its stars are never put in it (the stored bundle keeps them, nothing here shows them).
  const hideStars = rows.some((r) => r.type === "friend_review") && (await loadHideRatings(db, userId).catch(() => true));
  const reviewEntries = rows.flatMap((r) => (r.type === "friend_review" ? ((r.payload as schema.FriendReviewPayload).entries ?? []) : []));
  const departure = (r: { type: string; tmdbId: number | null; mediaType: string }, media: schema.MediaType) => r.type === "departure_soon" && r.mediaType === media && r.tmdbId;
  const movieIds = new Set<number>(rows.filter((r) => (movieTypes(r.type) && r.tmdbId) || departure(r, "movie")).map((r) => r.tmdbId!));
  const showIds = new Set<number>(rows.filter((r) => (tvTypes(r.type) && r.tmdbId) || departure(r, "tv")).map((r) => r.tmdbId!));
  const serviceKeys = [...new Set(rows.filter((r) => r.type === "departure_soon").map((r) => (r.payload as schema.DeparturePayload).service))];
  const serviceNames = new Map((serviceKeys.length ? await db.select({ key: services.key, name: services.name }).from(services).where(inArray(services.key, serviceKeys)) : []).map((s) => [s.key, s.name]));
  for (const e of reviewEntries) (e.kind === "movie" ? movieIds : showIds).add(e.tmdbId);
  const movieNow = new Map((movieIds.size ? await db.select({ id: movies.tmdbId, name: movies.title, posterPath: movies.posterPath }).from(movies).where(inArray(movies.tmdbId, [...movieIds])) : []).map((m) => [m.id, m]));
  const showNow = new Map((showIds.size ? await db.select({ id: shows.tmdbId, name: shows.name, posterPath: shows.posterPath }).from(shows).where(inArray(shows.tmdbId, [...showIds])) : []).map((m) => [m.id, m]));
  const movieTitle = (id: number | null, old: { title?: string; posterPath?: string | null }) => {
    const now = id ? movieNow.get(id) : undefined;
    return now ? { title: now.name as string | null, posterPath: now.posterPath } : { title: old.title ?? null, posterPath: old.posterPath ?? null };
  };
  const showTitle = (id: number | null, old: { showName?: string; posterPath?: string | null }) => {
    const now = id ? showNow.get(id) : undefined;
    return now ? { showName: now.name, posterPath: now.posterPath } : { showName: old.showName ?? UNKNOWN_SHOW_NAME, posterPath: old.posterPath ?? null };
  };
  return rows.flatMap((r): NotificationItem[] => {
    const base = { id: r.id, tmdbId: r.tmdbId, createdAt: r.createdAt, read: r.readAt !== null };
    if (r.type === "now_streaming") {
      const p = r.payload as schema.NowStreamingPayload;
      return [{ ...base, type: "now_streaming", payload: { services: p.services ?? [], ...movieTitle(r.tmdbId, p) } }];
    }
    if (r.type === "now_in_theaters") return [{ ...base, type: "now_in_theaters", payload: movieTitle(r.tmdbId, r.payload as schema.NowInTheatersPayload) }];
    if (r.type === "tv_new_episodes" || r.type === "tv_season_premiere") {
      const p = r.payload as schema.TvDropPayload;
      return [{ ...base, type: r.type, payload: { ...p, ...showTitle(r.tmdbId, p) } } as NotificationItem];
    }
    if (r.type === "tv_season_announced") {
      const p = r.payload as schema.TvSeasonPayload;
      return [{ ...base, type: "tv_season_announced", payload: { ...p, ...showTitle(r.tmdbId, p) } }];
    }
    if (r.type === "tv_on_your_services") {
      const p = r.payload as schema.TvServicesPayload;
      return [{ ...base, type: "tv_on_your_services", payload: { ...p, services: p.services ?? [], ...showTitle(r.tmdbId, p) } }];
    }
    if (r.type === "departure_soon") {
      const p = r.payload as schema.DeparturePayload;
      const now = r.tmdbId ? (r.mediaType === "tv" ? showNow : movieNow).get(r.tmdbId) : undefined;
      const title = { title: (now?.name ?? null) as string | null, posterPath: now?.posterPath ?? null };
      return [{ ...base, type: "departure_soon", payload: { mediaType: r.mediaType, service: p.service, serviceName: serviceLabel(p.service, serviceNames.get(p.service)), date: p.date, ...title } }];
    }
    if (r.type === "friend_review") {
      const entries = [...((r.payload as schema.FriendReviewPayload).entries ?? [])].sort((a, b) => b.at.localeCompare(a.at)).flatMap((e): FriendReviewLine[] => {
        const a = reviewAuthors.get(e.userId);
        if (!a) return [];
        const href = e.kind === "movie" ? `/movie/${e.tmdbId}` : e.kind === "tv" ? `/tv/${e.tmdbId}` : `/tv/${e.tmdbId}?season=${e.season ?? 1}#seasons`;
        const now = (e.kind === "movie" ? movieNow : showNow).get(e.tmdbId);
        const cur = now ? { title: now.name as string | null, posterPath: now.posterPath } : { title: e.title ?? null, posterPath: e.posterPath ?? null };
        return [{ kind: e.kind, ...cur, label: entryLabel(e) ?? (e.kind === "season" || e.kind === "episode" ? (e.label ?? null) : null), rating: !hideStars && canSee(a.shelves, "friend") ? e.rating : null, href, author: { handle: a.handle, name: a.name, image: a.image } }];
      });
      if (entries.length === 0) return [];
      const authors: FriendActor[] = [];
      for (const e of entries) if (!authors.some((a) => a.handle === e.author.handle)) authors.push(e.author);
      return [{ ...base, type: "friend_review", entries, authors }];
    }
    const actor = actors.get((r.payload as schema.FriendPayload).userId);
    if (r.type === "view_invited") {
      const id = (r.payload as schema.ViewPayload).viewId;
      const name = viewNames.get(id);
      return actor && name ? [{ ...base, type: "view_invited", actor, view: { id, name } }] : [];
    }
    if (r.type === "list_joined" || r.type === "list_items_added" || r.type === "list_invited") {
      const p = r.payload as schema.ListPayload;
      const name = (r.type === "list_invited" ? invitedNames : listNames).get(p.slug);
      return actor && name ? [{ ...base, type: r.type, actor, list: { slug: p.slug, name }, count: p.count ?? 1 }] : [];
    }
    return actor ? [{ ...base, type: r.type as "friend_request" | "friend_accepted", actor }] : [];
  });
}

/**
 * Mark ONE of the user's notifications read (what tapping its push does). Idempotent; a notification that isn't the user's (or doesn't exist)
 * changes nothing. Returns the user's unread count afterwards (for the app badge).
 */
export async function markRead(db: Db, userId: string, id: string): Promise<number> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId), isNull(notifications.readAt)));
  return unreadCount(db, userId);
}

/** Mark everything unread as read (idempotent). */
export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}
