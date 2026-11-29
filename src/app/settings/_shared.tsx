import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSessionUser, type SessionUser } from "@/lib/session";

/** The signed-in user, or a redirect to sign-in that comes back to this page. Call under Suspense (it reads the request). */
export async function requireSettingsUser(path: string): Promise<SessionUser> {
  await connection();
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${path}`);
  return user;
}

/** Every Settings page: a skeleton while its own data loads (the shell around it is static). */
export function SettingsPageBody({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="skeleton mt-4 h-64 rounded-2xl" />}>{children}</Suspense>;
}
