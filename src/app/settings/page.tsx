import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { SettingsList } from "@/components/account/settings-list";
import { getHomeSections } from "@/lib/home-sections-prefs";
import { resolveSections, SECTION_KEYS } from "@/lib/home-sections";
import { parseFilters } from "@/lib/movie-filters";
import { getNotificationSettings } from "@/lib/notification-prefs";
import { settingsTitle } from "@/lib/page-title";
import { ensureHandle, getPrivacy } from "@/lib/profile";
import { listDevices } from "@/lib/push-subscriptions";
import { getDefaults } from "@/lib/user-prefs";
import { AccountSection } from "./account-section";
import { SettingsPageBody } from "./_shared";

export const metadata: Metadata = { title: settingsTitle() };

/**
 * `/settings`: on phones the list of the five pages (iOS Settings); above 700px the sidebar is next to it and this URL shows Account (no redirect:
 * the same URL must be the list on a phone). Each half is shown with CSS only and streams on its own; the list reads just the small facts its
 * status lines need.
 */
export default function SettingsPage() {
  return (
    <>
      <Suspense fallback={<div className="skeleton mt-4 h-64 rounded-2xl wide:hidden" />}>
        <List />
      </Suspense>
      <div className="phone:hidden">
        <SettingsPageBody>
          <AccountSection path="/settings" />
        </SettingsPageBody>
      </div>
    </>
  );
}

async function List() {
  await connection();
  const { prefs, user } = await getDefaults();
  if (!user) redirect("/sign-in?next=/settings");
  const [handle, home, notifications, devices, privacy] = await Promise.all([
    ensureHandle(db, user.id, user.name).catch(() => null),
    getHomeSections(db, user.id).catch(() => resolveSections(null)),
    getNotificationSettings(db, user.id).catch(() => null),
    listDevices(db, user.id).catch(() => []),
    getPrivacy(db, user.id).catch(() => null),
  ]);
  return (
    <SettingsList
      status={{
        handle,
        services: parseFilters(prefs).services.length,
        carousel: home.carousel,
        homeOn: SECTION_KEYS.filter((k) => home[k]).length,
        homeTotal: SECTION_KEYS.length,
        // "Push on" = the global switch is on and ANY device is registered (not necessarily this one).
        pushOn: !!notifications?.pushEnabled && devices.length > 0,
        shelvesVisibility: privacy?.shelvesVisibility ?? null,
      }}
    />
  );
}
