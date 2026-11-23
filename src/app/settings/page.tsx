import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { SettingsForm, type SettingsValues } from "@/components/account/settings-form";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { parseFilters } from "@/lib/movie-filters";
import { getFilterOptions } from "@/lib/movies-query";
import { ensureHandle, getPrivacy } from "@/lib/profile";
import { BlockedUsers } from "@/components/social/blocked-users";
import { listBlocked } from "@/lib/friends";
import { getDefaults } from "@/lib/user-prefs";

export const metadata: Metadata = { title: "Settings · Matinee" };

export default function SettingsPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-4">
        <h1 className="mb-1 mt-4 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:mt-6 min-[701px]:text-[30px]">Settings</h1>
        <Suspense fallback={<div className="skeleton mt-8 h-64 max-w-[640px] rounded-2xl" />}>
          <Form />
        </Suspense>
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
    minCritics: f.minCritics,
    minAudience: f.minAudience,
    minVotes: f.minVotes,
    ...(await getPrivacy(db, user.id)),
  };
  const blocked = await listBlocked(db, user.id).catch(() => []);
  return (
    <div className="max-w-[860px]">
      <SettingsForm initial={initial} options={options} email={user.email} blocked={<BlockedUsers people={blocked} />} />
    </div>
  );
}
