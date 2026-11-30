import type { Metadata } from "next";
import { db } from "@/db";
import { NotificationsSettings } from "@/components/account/notification-settings";
import { SettingsHeading } from "@/components/account/settings-section";
import { countryName, REFERENCE_COUNTRY } from "@/lib/countries";
import { getCountry } from "@/lib/country-db";
import { getNotificationSettings } from "@/lib/notification-prefs";
import { settingsTitle } from "@/lib/page-title";
import { listDevices } from "@/lib/push-subscriptions";
import { requireSettingsUser, SettingsPageBody } from "../_shared";

export const metadata: Metadata = { title: settingsTitle("notifications") };

export default function NotificationsSettingsPage() {
  return (
    <SettingsPageBody>
      <Content />
    </SettingsPageBody>
  );
}

async function Content() {
  const user = await requireSettingsUser("/settings/notifications");
  const [settings, devices, country] = await Promise.all([getNotificationSettings(db, user.id).catch(() => null), listDevices(db, user.id).catch(() => []), getCountry()]);
  return (
    <>
      <SettingsHeading>Notifications</SettingsHeading>
      {settings ? <NotificationsSettings settings={settings} devices={devices} departuresNote={country === REFERENCE_COUNTRY ? undefined : `Not available for ${countryName(country)} yet: we only know when titles leave services in ${countryName(REFERENCE_COUNTRY)}.`} /> : <p className="py-8 text-sm text-fg-3">Couldn’t load your notification settings. Please reload the page.</p>}
    </>
  );
}
