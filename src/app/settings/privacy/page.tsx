import type { Metadata } from "next";
import { db } from "@/db";
import { PrivacyForm } from "@/components/account/privacy-form";
import { SettingsHeading } from "@/components/account/settings-section";
import { BlockedUsers } from "@/components/social/blocked-users";
import { MutedFriends } from "@/components/social/muted-friends";
import { listBlocked, listMuted } from "@/lib/friends";
import { settingsTitle } from "@/lib/page-title";
import { getPrivacy } from "@/lib/profile";
import { requireSettingsUser, SettingsPageBody } from "../_shared";

export const metadata: Metadata = { title: settingsTitle("privacy") };

export default function PrivacySettingsPage() {
  return (
    <SettingsPageBody>
      <Content />
    </SettingsPageBody>
  );
}

async function Content() {
  const user = await requireSettingsUser("/settings/privacy");
  const [privacy, blocked, muted] = await Promise.all([getPrivacy(db, user.id), listBlocked(db, user.id).catch(() => []), listMuted(db, user.id).catch(() => [])]);
  return (
    <>
      <SettingsHeading>Privacy &amp; safety</SettingsHeading>
      <PrivacyForm initial={privacy} />
      <MutedFriends people={muted} />
      <BlockedUsers people={blocked} />
    </>
  );
}
