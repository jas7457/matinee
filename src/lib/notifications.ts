import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";

const { notifications } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return r?.n ?? 0;
}

export type NotificationItem = {
  id: string;
  type: schema.NotificationType;
  tmdbId: number | null;
  payload: schema.NowStreamingPayload;
  createdAt: Date;
  read: boolean;
};

export async function listNotifications(db: Db, userId: string, limit = 50): Promise<NotificationItem[]> {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, type: r.type, tmdbId: r.tmdbId, payload: r.payload, createdAt: r.createdAt, read: r.readAt !== null }));
}

/** Mark everything unread as read (idempotent). */
export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}
