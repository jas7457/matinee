import { eq } from "drizzle-orm";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { userSettings } from "@/db/schema";
import { pendingRequestCount } from "@/lib/friends";
import { authEnabled } from "@/lib/auth-config";
import { unreadCount } from "@/lib/notifications";
import { getSessionUser } from "@/lib/session";
import { AccountMenu } from "./account/account-menu";
import { HeaderSearch } from "./search/header-search";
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
  const [unread, requests, handle] = await Promise.all([
    unreadCount(db, user.id).catch(() => 0),
    pendingRequestCount(db, user.id).catch(() => 0),
    db.select({ handle: userSettings.handle }).from(userSettings).where(eq(userSettings.userId, user.id)).then((r) => r[0]?.handle ?? null).catch(() => null),
  ]);
  return <AccountMenu name={user.name} email={user.email} image={user.image} unread={unread} handle={handle} requests={requests} />;
}

const NAV = [
  { key: "home", href: "/", label: "At Home" },
  { key: "theaters", href: "/theaters", label: "In Theaters" },
] as const;

/**
 * `overlay`: sits on top of the page's hero artwork (movie page) with a soft dark gradient for legibility.
 * `accent`: overrides the wordmark dot and the active-nav underline (the movie page passes its poster accent).
 */
export function SiteHeader({ overlay = false, accent, active = "home" }: { overlay?: boolean; accent?: string; /** Which nav link is current (movie pages: neither). */ active?: "home" | "theaters" | null }) {
  return (
    <header style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined} className={overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}>
      <div className="wrap flex h-[60px] items-center gap-3 min-[420px]:gap-5 min-[701px]:h-[72px] min-[701px]:gap-9">
        <Link href="/" aria-label="Matinee home" className="pt-0.5">
          <Wordmark className="text-[32px] min-[701px]:text-4xl" />
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-[14px] whitespace-nowrap text-sm font-medium min-[420px]:gap-[18px] min-[701px]:gap-[26px] min-[701px]:text-[15px]">
          {NAV.map((n) => (
            <Link
              key={n.key}
              href={n.href}
              aria-current={active === n.key ? "page" : undefined}
              className={`relative py-2 transition-colors ${active === n.key ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-fg-2 hover:text-fg"}`}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        {/* Search and account sit together on the right (their own auto margins are neutralized). */}
        <div className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap min-[701px]:gap-2 [&>*]:ml-0!">
          <HeaderSearch />
          <Suspense fallback={null}>
            <HeaderAccount />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
