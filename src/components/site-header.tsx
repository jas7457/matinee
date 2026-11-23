import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { authEnabled } from "@/lib/auth-config";
import { unreadCount } from "@/lib/notifications";
import { getSessionUser } from "@/lib/session";
import { AccountMenu } from "./account/account-menu";
import { SignInLink } from "./account/sign-in-link";
import { Wordmark } from "./wordmark";

/** Right side of the header: "Sign in" or the account menu. Renders nothing at all until sign-in is configured. */
async function HeaderAccount() {
  if (!authEnabled()) return null;
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return <SignInLink className="ml-auto rounded-full px-3 py-2 text-sm font-medium text-fg-2 transition-colors hover:text-fg min-[701px]:text-[15px]" />;
  }
  const unread = await unreadCount(db, user.id).catch(() => 0);
  return <AccountMenu name={user.name} email={user.email} image={user.image} unread={unread} />;
}

/**
 * `overlay`: sits on top of the page's hero artwork (movie page) with a soft dark gradient for legibility.
 * `accent`: overrides the wordmark dot and the active-nav underline (the movie page passes its poster accent).
 */
export function SiteHeader({ overlay = false, accent }: { overlay?: boolean; accent?: string }) {
  return (
    <header style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined} className={overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}>
      <div className="wrap flex h-[60px] items-center gap-5 min-[701px]:h-[72px] min-[701px]:gap-9">
        <Link href="/" aria-label="Matinee home" className="pt-0.5">
          <Wordmark className="text-[32px] min-[701px]:text-4xl" />
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-[18px] text-sm font-medium min-[701px]:gap-[26px] min-[701px]:text-[15px]">
          <Link href="/" aria-current="page" className="relative py-2 text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent">
            At Home
          </Link>
          <span aria-disabled="true" title="Coming soon" className="inline-flex cursor-default items-center gap-2 text-fg-3">
            In Theaters
            <small className="hidden rounded-md border border-line-2 px-1.5 py-1 text-xs font-medium leading-none min-[701px]:inline">Soon</small>
          </span>
        </nav>
        <Suspense fallback={null}>
          <HeaderAccount />
        </Suspense>
      </div>
    </header>
  );
}
