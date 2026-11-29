import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { HomeSectionsSettings } from "@/components/account/home-sections-settings";
import { getHomeSections } from "@/lib/home-sections-prefs";
import { resolveSections } from "@/lib/home-sections";
import { SavedViewsSettings } from "@/components/account/saved-views-settings";
import { SettingsForm, type SettingsValues } from "@/components/account/settings-form";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { parseFilters } from "@/lib/movie-filters";
import { getFilterOptions } from "@/lib/movies-query";
import { ensureHandle, getPrivacy } from "@/lib/profile";
import { BlockedUsers } from "@/components/social/blocked-users";
import { MutedFriends } from "@/components/social/muted-friends";
import { listBlocked, listMuted } from "@/lib/friends";
import { listViews } from "@/lib/saved-views";
import { getDefaults } from "@/lib/user-prefs";
import { NotificationsSettings } from "@/components/account/notification-settings";
import { getNotificationSettings } from "@/lib/notification-prefs";
import { listDevices } from "@/lib/push-subscriptions";

export const metadata: Metadata = { title: "Settings · Matinee" };

export default function SettingsPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-4">
        {/* One centred column: titles on the left, controls on the right from 901px up; stacked below. */}
        <div className="mx-auto w-full max-w-[1040px]">
          <h1 className="mb-6 mt-4 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:mt-6 min-[701px]:text-[30px]">Settings</h1>
          <Suspense fallback={<div className="skeleton h-64 rounded-2xl" />}>
            <Form />
          </Suspense>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

async function Form() {
  await connection();
  const { prefs, user } = await getDefaults();
  if (!user) redirect("/sign-in?next=/settings");
  const f = parseFilters(prefs);
  const options = await getFilterOptions(db);
  const initial: SettingsValues = {
    name: user.name,
    handle: await ensureHandle(db, user.id, user.name),
    services: f.services,
    languages: f.languages,
    released: f.released,
    minCritics: f.minCritics,
    minAudience: f.minAudience,
    minVotes: f.minVotes,
    ...(await getPrivacy(db, user.id)),
  };
  const blocked = await listBlocked(db, user.id).catch(() => []);
  const muted = await listMuted(db, user.id).catch(() => []);
  const views = await listViews(db, user.id).catch(() => []);
  const homeSections = await getHomeSections(db, user.id).catch(() => resolveSections(null));
  const notifications = await getNotificationSettings(db, user.id).catch(() => null);
  const devices = await listDevices(db, user.id).catch(() => []);
  return (
    <SettingsForm
      initial={initial}
      options={options}
      email={user.email}
      extra={
        <>
          <HomeSectionsSettings initial={homeSections} />
          {notifications && <NotificationsSettings settings={notifications} devices={devices} />}
          <SavedViewsSettings initial={views} />
        </>
      }
      blocked={
        <>
          <MutedFriends people={muted} />
          <BlockedUsers people={blocked} />
        </>
      }
    />
  );
}
