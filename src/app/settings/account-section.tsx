import { db } from "@/db";
import { AccountForm } from "@/components/account/account-form";
import { SettingsHeading } from "@/components/account/settings-section";
import { ensureHandle } from "@/lib/profile";
import { requireSettingsUser } from "./_shared";

/** Settings → Account. Also what `/settings` shows on desktop (the phone shows the list there), so the data is read by name only. */
export async function AccountSection({ path }: { path: string }) {
  const user = await requireSettingsUser(path);
  const handle = await ensureHandle(db, user.id, user.name);
  return (
    <>
      <SettingsHeading>Account</SettingsHeading>
      <AccountForm initial={{ name: user.name, handle }} email={user.email} image={user.image ?? null} />
    </>
  );
}
