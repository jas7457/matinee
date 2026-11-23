import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";

import { safeImage } from "./social";

const { notifications, user, userSettings } = schema;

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
  | { type: "friend_request" | "friend_accepted"; /** Their CURRENT handle and name. */ actor: FriendActor }
);

export async function listNotifications(db: Db, userId: string, limit = 50): Promise<NotificationItem[]> {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
  // Friend notifications show who did it with their current handle and name (resolved here; deleted users drop out).
  const actorIds = [...new Set(rows.filter((r) => r.type === "friend_request" || r.type === "friend_accepted").map((r) => (r.payload as schema.FriendPayload).userId))];
  const actors = new Map<string, FriendActor>();
  if (actorIds.length) {
    const found = await db
      .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle })
      .from(user)
      .innerJoin(userSettings, eq(userSettings.userId, user.id))
      .where(inArray(user.id, actorIds));
    for (const a of found) if (a.handle) actors.set(a.id, { handle: a.handle, name: a.name, image: safeImage(a.image) });
  }
  return rows.flatMap((r): NotificationItem[] => {
    const base = { id: r.id, tmdbId: r.tmdbId, createdAt: r.createdAt, read: r.readAt !== null };
    if (r.type === "now_streaming") return [{ ...base, type: "now_streaming", payload: r.payload as schema.NowStreamingPayload }];
    if (r.type === "now_in_theaters") return [{ ...base, type: "now_in_theaters", payload: r.payload as schema.NowInTheatersPayload }];
    const actor = actors.get((r.payload as schema.FriendPayload).userId);
    return actor ? [{ ...base, type: r.type, actor }] : [];
  });
}

/** Mark everything unread as read (idempotent). */
export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}
