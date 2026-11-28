import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { userSettings } from "@/db/schema";
import { pendingRequestCount } from "@/lib/friends";
import { authEnabled } from "@/lib/auth-config";
import { unreadCount } from "@/lib/notifications";
import { getSessionUser } from "@/lib/session";
import { AccountMenu } from "./account/account-menu";
import { AppBadge } from "./pwa/pwa-register";
import { BrandLink } from "./nav/brand-link";
import { BackButton } from "./nav/back-button";
import { BottomBar, LiveBottomBar } from "./nav/bottom-bar";
import { LivePrimaryNav, PrimaryNav } from "./nav/primary-nav";
import { HeaderSearch } from "./search/header-search";
import { SignInLink } from "./account/sign-in-link";

/** Right side of the header: "Sign in" or the account menu. Renders nothing at all until sign-in is configured. */
async function HeaderAccount() {
  if (!authEnabled()) return null;
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return <SignInLink className="hit press ml-auto rounded-full px-3 py-2 text-[15px] font-medium text-fg-2 transition-colors hover:text-fg" />;
  }
  const [unread, requests, handle] = await Promise.all([
    unreadCount(db, user.id).catch(() => 0),
    pendingRequestCount(db, user.id).catch(() => 0),
    db.select({ handle: userSettings.handle }).from(userSettings).where(eq(userSettings.userId, user.id)).then((r) => r[0]?.handle ?? null).catch(() => null),
  ]);
  return (
    <>
      <AccountMenu name={user.name} email={user.email} image={user.image} unread={unread} handle={handle} requests={requests} />
      <AppBadge count={unread} />
    </>
  );
}

/**
 * The site chrome: the header (wordmark, the Movies / TV tabs, search, account) and, on a phone, the bottom tab bar.
 * Which tab is current comes from the URL (`tabOfPath` in `src/lib/nav.ts`), so pages pass nothing.
 * `overlay`: sits on top of the page's hero artwork (movie page) with a soft dark gradient for legibility.
 * `accent`: overrides the wordmark dot and the current-tab underline (the movie page passes its poster accent).
 */
export function SiteHeader({ overlay = false, accent }: { overlay?: boolean; accent?: string }) {
  return (
    <>
      <header style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined} className={`pt-[env(safe-area-inset-top)] ${overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}`}>
        <div className="wrap flex h-[60px] items-center gap-3 min-[701px]:h-[72px] min-[701px]:gap-10">
          <div className="flex shrink-0 items-center">
            <Suspense fallback={null}>
              <BackButton />
            </Suspense>
            <BrandLink />
          </div>
          <Suspense fallback={<PrimaryNav tab={null} />}>
            <LivePrimaryNav />
          </Suspense>
          {/* Search and account sit together on the right (their own auto margins are neutralized). On a phone, Search is a bottom tab. */}
          <div className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap min-[701px]:gap-2 [&>*]:ml-0!">
            <HeaderSearch />
            <Suspense fallback={null}>
              <HeaderAccount />
            </Suspense>
          </div>
        </div>
      </header>
      <Suspense fallback={<BottomBar tab={null} interactive={false} />}>
        <LiveBottomBar />
      </Suspense>
    </>
  );
}
