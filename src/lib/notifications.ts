import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";

import { safeImage } from "./social";

const { notifications, user, userSettings, lists } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return r?.n ?? 0;
}

export type FriendActor = { handle: string; name: string; image: string | null };
export type NotificationItem = { id: string; tmdbId: number | null; createdAt: Date; read: boolean } & (
  | { type: "now_streaming"; payload: schema.NowStreamingPayload }
  | { type: "now_in_theaters"; payload: schema.NowInTheatersPayload }
  | { type: "series_new_part"; payload: schema.SeriesNewPartPayload }
  | { type: "series_part_arrived"; payload: schema.SeriesArrivedPayload }
  | { type: "tv_new_episodes"; payload: schema.TvDropPayload }
  | { type: "tv_season_premiere"; payload: schema.TvDropPayload }
  | { type: "tv_season_announced"; payload: schema.TvSeasonPayload }
  | { type: "tv_on_your_services"; payload: schema.TvServicesPayload }
  | { type: "friend_request" | "friend_accepted"; /** Their CURRENT handle and name. */ actor: FriendActor }
  | { type: "list_joined" | "list_items_added"; actor: FriendActor; /** The list's CURRENT name. */ list: { slug: string; name: string }; /** Movies added (list_items_added). */ count: number }
);

export async function listNotifications(db: Db, userId: string, limit = 50): Promise<NotificationItem[]> {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
  // Friend notifications show who did it with their current handle and name (resolved here; deleted users drop out).
  const isList = (t: string) => t === "list_joined" || t === "list_items_added";
  const actorIds = [...new Set(rows.filter((r) => r.type === "friend_request" || r.type === "friend_accepted" || isList(r.type)).map((r) => (r.payload as schema.FriendPayload).userId))];
  const actors = new Map<string, FriendActor>();
  if (actorIds.length) {
    const found = await db
      .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle })
      .from(user)
      .innerJoin(userSettings, eq(userSettings.userId, user.id))
      .where(inArray(user.id, actorIds));
    for (const a of found) if (a.handle) actors.set(a.id, { handle: a.handle, name: a.name, image: safeImage(a.image) });
  }
  // List notifications show the list's current name (a deleted list drops out). Only a list's owner is notified, hence the owner filter.
  const slugs = [...new Set(rows.filter((r) => isList(r.type)).map((r) => (r.payload as schema.ListPayload).slug))];
  const listNames = new Map(slugs.length ? (await db.select({ slug: lists.slug, name: lists.name }).from(lists).where(and(inArray(lists.slug, slugs), eq(lists.ownerId, userId)))).map((l) => [l.slug, l.name]) : []);
  return rows.flatMap((r): NotificationItem[] => {
    const base = { id: r.id, tmdbId: r.tmdbId, createdAt: r.createdAt, read: r.readAt !== null };
    if (r.type === "now_streaming") return [{ ...base, type: "now_streaming", payload: r.payload as schema.NowStreamingPayload }];
    if (r.type === "now_in_theaters") return [{ ...base, type: "now_in_theaters", payload: r.payload as schema.NowInTheatersPayload }];
    if (r.type === "series_new_part") return [{ ...base, type: "series_new_part", payload: r.payload as schema.SeriesNewPartPayload }];
    if (r.type === "series_part_arrived") return [{ ...base, type: "series_part_arrived", payload: r.payload as schema.SeriesArrivedPayload }];
    if (r.type === "tv_new_episodes" || r.type === "tv_season_premiere") return [{ ...base, type: r.type, payload: r.payload as schema.TvDropPayload } as NotificationItem];
    if (r.type === "tv_season_announced") return [{ ...base, type: "tv_season_announced", payload: r.payload as schema.TvSeasonPayload }];
    if (r.type === "tv_on_your_services") return [{ ...base, type: "tv_on_your_services", payload: r.payload as schema.TvServicesPayload }];
    const actor = actors.get((r.payload as schema.FriendPayload).userId);
    if (r.type === "list_joined" || r.type === "list_items_added") {
      const p = r.payload as schema.ListPayload;
      const name = listNames.get(p.slug);
      return actor && name ? [{ ...base, type: r.type, actor, list: { slug: p.slug, name }, count: p.count ?? 1 }] : [];
    }
    return actor ? [{ ...base, type: r.type as "friend_request" | "friend_accepted", actor }] : [];
  });
}

/** Mark everything unread as read (idempotent). */
export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}
