/**
 * Notification settings. Two layers, both default to "send":
 *  1. global, per type (`notification_prefs`; no row = on): every sender asks `enabledUsers` / `isEnabled` before it writes a notification;
 *  2. per title for shows (`title_notify`; no row = the shelf's default): see `wantsTvNotification` in tv-tracking.ts.
 * No `server-only` import: the sync jobs (plain Node) use this too.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { NOTIFICATION_GROUPS, type SettingsNotificationType } from "./notification-types";

const { notificationPrefs, titleNotify } = schema;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** Per user, the types switched OFF (users without a row are absent from the map). */
export async function disabledTypes(db: Db, userIds: string[], types?: schema.NotificationType[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const ids = [...new Set(userIds)];
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await db
      .select({ userId: notificationPrefs.userId, type: notificationPrefs.type })
      .from(notificationPrefs)
      .where(and(inArray(notificationPrefs.userId, ids.slice(i, i + 1000)), eq(notificationPrefs.enabled, false), types ? inArray(notificationPrefs.type, types) : undefined));
    for (const r of rows) (out.get(r.userId) ?? out.set(r.userId, new Set()).get(r.userId)!).add(r.type);
  }
  return out;
}

/** Keep only the rows whose user wants `type` (global toggle). */
export async function enabledRows<T extends { userId: string }>(db: Db, rows: T[], type: schema.NotificationType): Promise<T[]> {
  if (!rows.length) return rows;
  const off = await disabledTypes(db, rows.map((r) => r.userId), [type]);
  return rows.filter((r) => !off.get(r.userId)?.has(type));
}

/** Does this user want this type? (Global toggle only.) */
export async function isEnabled(db: Db, userId: string, type: schema.NotificationType): Promise<boolean> {
  return (await enabledRows(db, [{ userId }], type)).length > 0;
}

/** Per-title modes of these users for these shows (a missing entry = shelf default). Key: `${userId}|${tmdbId}`. */
export async function titleModes(db: Db, userIds: string[], showIds: number[]): Promise<Map<string, schema.TitleNotifyMode>> {
  const out = new Map<string, schema.TitleNotifyMode>();
  if (!userIds.length || !showIds.length) return out;
  const rows = await db
    .select({ userId: titleNotify.userId, tmdbId: titleNotify.tmdbId, mode: titleNotify.mode })
    .from(titleNotify)
    .where(and(eq(titleNotify.mediaType, "tv"), inArray(titleNotify.userId, [...new Set(userIds)]), inArray(titleNotify.tmdbId, [...new Set(showIds)])));
  for (const r of rows) out.set(`${r.userId}|${r.tmdbId}`, r.mode);
  return out;
}

export type NotificationSettings = {
  groups: { id: string; label: string; items: { type: SettingsNotificationType; label: string; hint: string; enabled: boolean; /** The Push channel of this type (default on). */ push: boolean }[] }[];
  /** The shows with a per-title override (all / seasons / off), by name. */
  titles: { tmdbId: number; name: string; mode: schema.TitleNotifyMode }[];
  /** Not a bell setting: whether the Activity feed shows friends' reviews (`user_settings.feed_friend_reviews`, default on). */
  feedFriendReviews: boolean;
};

/** Every toggle with the user's current value (default on), grouped TV / Movies / Friends and lists, plus the user's per-show overrides. */
export async function getNotificationSettings(db: Db, userId: string): Promise<NotificationSettings> {
  const off = (await disabledTypes(db, [userId])).get(userId) ?? new Set<string>();
  const titles = await db
    .select({ tmdbId: titleNotify.tmdbId, name: schema.shows.name, mode: titleNotify.mode })
    .from(titleNotify)
    .innerJoin(schema.shows, eq(schema.shows.tmdbId, titleNotify.tmdbId))
    .where(and(eq(titleNotify.userId, userId), eq(titleNotify.mediaType, "tv")))
    .orderBy(schema.shows.sortName);
  const pushOff = new Set((await db.select({ type: notificationPrefs.type }).from(notificationPrefs).where(and(eq(notificationPrefs.userId, userId), eq(notificationPrefs.pushEnabled, false)))).map((r) => r.type as string));
  const [feed] = await db.select({ on: schema.userSettings.feedFriendReviews }).from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  return { feedFriendReviews: feed?.on ?? true, groups: NOTIFICATION_GROUPS.map((g) => ({ id: g.id, label: g.label, items: g.items.map((i) => ({ type: i.type, label: i.label, hint: i.hint, enabled: !off.has(i.type), push: !pushOff.has(i.type) })) })), titles };
}

/** Switch a type on or off for the user (idempotent). */
export async function setNotificationPref(db: Db, userId: string, type: SettingsNotificationType, enabled: boolean, now = new Date()): Promise<void> {
  await db
    .insert(notificationPrefs)
    .values({ userId, type, enabled, updatedAt: now })
    .onConflictDoUpdate({ target: [notificationPrefs.userId, notificationPrefs.type], set: { enabled, updatedAt: now } });
}

/** Switch the Push channel of a type on or off for the user (idempotent; the bell switch `enabled` is untouched, a new row starts with it on). */
export async function setPushPref(db: Db, userId: string, type: SettingsNotificationType, pushEnabled: boolean, now = new Date()): Promise<void> {
  await db
    .insert(notificationPrefs)
    .values({ userId, type, enabled: true, pushEnabled, updatedAt: now })
    .onConflictDoUpdate({ target: [notificationPrefs.userId, notificationPrefs.type], set: { pushEnabled, updatedAt: now } });
}

/** Set (all / seasons / off) or reset (null → the shelf's default) the user's per-title mode for a show (idempotent). */
export async function setTitleNotifyMode(db: Db, userId: string, tmdbId: number, mode: schema.TitleNotifyMode | null, now = new Date()): Promise<void> {
  if (mode === null) {
    await db.delete(titleNotify).where(and(eq(titleNotify.userId, userId), eq(titleNotify.mediaType, "tv"), eq(titleNotify.tmdbId, tmdbId)));
    return;
  }
  await db
    .insert(titleNotify)
    .values({ userId, mediaType: "tv", tmdbId, mode, updatedAt: now })
    .onConflictDoUpdate({ target: [titleNotify.userId, titleNotify.mediaType, titleNotify.tmdbId], set: { mode, updatedAt: now } });
}

/** "Show friends' reviews in Activity" (the feed; idempotent). Creates the settings row when the user has none yet. */
export async function setFeedFriendReviews(db: Db, userId: string, enabled: boolean, now = new Date()): Promise<void> {
  await db
    .insert(schema.userSettings)
    .values({ userId, feedFriendReviews: enabled, updatedAt: now })
    .onConflictDoUpdate({ target: schema.userSettings.userId, set: { feedFriendReviews: enabled, updatedAt: now } });
}
