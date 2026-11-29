/**
 * Notification settings. Layers, all default to "send":
 *  1. per type, In-app (`notification_prefs.enabled`, no row = on): every sender asks `enabledRows` / `isEnabled` before it writes a notification
 *     (off = no row, nothing in the bell, nothing to push);
 *  2. per type, Push (`notification_prefs.push_enabled`, no row = on) and the user's global push switch (`user_settings.push_enabled`): only
 *     `deliverPendingPush` asks (`pushOffTypes` / `pushOffUsers`); a push needs In-app AND Push AND the global switch (`pushAllowed`);
 *  3. per title for shows (`title_notify`; no row = the shelf's default): see `wantsTvNotification` in tv-tracking.ts.
 * A new notification type needs nothing here: add it to NOTIFICATION_GROUPS and every layer (settings page, senders' check, delivery) applies.
 * No `server-only` import: the sync jobs (plain Node) use this too.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { NOTIFICATION_GROUPS, type SettingsNotificationType } from "./notification-types";

const { notificationPrefs, titleNotify, userSettings } = schema;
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

/** Per user, the types whose Push channel is switched OFF (whatever In-app says; users without such a row are absent from the map). */
export async function pushOffTypes(db: Db, userIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const ids = [...new Set(userIds)];
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await db
      .select({ userId: notificationPrefs.userId, type: notificationPrefs.type })
      .from(notificationPrefs)
      .where(and(inArray(notificationPrefs.userId, ids.slice(i, i + 1000)), eq(notificationPrefs.pushEnabled, false)));
    for (const r of rows) (out.get(r.userId) ?? out.set(r.userId, new Set()).get(r.userId)!).add(r.type);
  }
  return out;
}

/** Of these users, the ones whose GLOBAL push switch is off. */
export async function pushOffUsers(db: Db, userIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(userIds)];
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await db
      .select({ userId: userSettings.userId })
      .from(userSettings)
      .where(and(inArray(userSettings.userId, ids.slice(i, i + 1000)), eq(userSettings.pushEnabled, false)));
    for (const r of rows) out.add(r.userId);
  }
  return out;
}

/** The one rule for "may this type be pushed to this user": global switch on, In-app on, Push on. */
export function pushAllowed(s: { global: boolean; inApp: boolean; push: boolean }): boolean {
  return s.global && s.inApp && s.push;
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
  groups: { id: string; label: string; items: { type: SettingsNotificationType; label: string; hint: string; /** In-app (the bell). */ enabled: boolean; /** Push channel (the stored choice; it only applies while `enabled`). */ push: boolean }[] }[];
  /** The global push switch: off = no push of any type on any device. */
  pushEnabled: boolean;
  /** The shows with a per-title override (all / seasons / off), by name. */
  titles: { tmdbId: number; name: string; mode: schema.TitleNotifyMode }[];
};

/** Every toggle with the user's current value (default on), grouped TV / Movies / Friends and lists, plus the user's per-show overrides. */
export async function getNotificationSettings(db: Db, userId: string): Promise<NotificationSettings> {
  const off = (await disabledTypes(db, [userId])).get(userId) ?? new Set<string>();
  const pushOff = (await pushOffTypes(db, [userId])).get(userId) ?? new Set<string>();
  const globalOff = (await pushOffUsers(db, [userId])).has(userId);
  const titles = await db
    .select({ tmdbId: titleNotify.tmdbId, name: schema.shows.name, mode: titleNotify.mode })
    .from(titleNotify)
    .innerJoin(schema.shows, eq(schema.shows.tmdbId, titleNotify.tmdbId))
    .where(and(eq(titleNotify.userId, userId), eq(titleNotify.mediaType, "tv")))
    .orderBy(schema.shows.sortName);
  return { pushEnabled: !globalOff, groups: NOTIFICATION_GROUPS.map((g) => ({ id: g.id, label: g.label, items: g.items.map((i) => ({ type: i.type, label: i.label, hint: i.hint, enabled: !off.has(i.type), push: !pushOff.has(i.type) })) })), titles };
}

/**
 * Switch In-app for a type on or off for the user (idempotent). Off = no notification of this type is created (nothing in the bell, so
 * nothing to push either). The type's Push choice is left alone (it is remembered for when In-app comes back on).
 */
export async function setNotificationPref(db: Db, userId: string, type: SettingsNotificationType, enabled: boolean, now = new Date()): Promise<void> {
  await db
    .insert(notificationPrefs)
    .values({ userId, type, enabled, updatedAt: now })
    .onConflictDoUpdate({ target: [notificationPrefs.userId, notificationPrefs.type], set: { enabled, updatedAt: now } });
}

/**
 * Switch the Push channel of a type on or off (idempotent; In-app is untouched, a new row starts with it on). Push can't be switched ON while
 * In-app is off for the type: returns false (and changes nothing) then. Switching it off is always allowed.
 */
export async function setPushPref(db: Db, userId: string, type: SettingsNotificationType, push: boolean, now = new Date()): Promise<boolean> {
  if (push) {
    const [row] = await db.select({ enabled: notificationPrefs.enabled }).from(notificationPrefs).where(and(eq(notificationPrefs.userId, userId), eq(notificationPrefs.type, type)));
    if (row && !row.enabled) return false;
  }
  await db
    .insert(notificationPrefs)
    .values({ userId, type, enabled: true, pushEnabled: push, updatedAt: now })
    .onConflictDoUpdate({ target: [notificationPrefs.userId, notificationPrefs.type], set: { pushEnabled: push, updatedAt: now } });
  return true;
}

/** The global push switch (idempotent; creates the settings row when the user has none yet). Per-type In-app / Push choices are untouched. */
export async function setGlobalPush(db: Db, userId: string, enabled: boolean, now = new Date()): Promise<void> {
  await db
    .insert(userSettings)
    .values({ userId, pushEnabled: enabled, updatedAt: now })
    .onConflictDoUpdate({ target: userSettings.userId, set: { pushEnabled: enabled, updatedAt: now } });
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
