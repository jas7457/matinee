import type { Metadata } from "next";
import { settingsTitle } from "@/lib/page-title";
import { SettingsPageBody } from "../_shared";
import { AccountSection } from "../account-section";

export const metadata: Metadata = { title: settingsTitle("account") };

export default function AccountPage() {
  return (
    <SettingsPageBody>
      <AccountSection path="/settings/account" />
    </SettingsPageBody>
  );
}
