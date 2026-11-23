import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { WelcomeForm } from "@/components/account/welcome-form";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { safeNext } from "@/lib/auth-config";
import { ensureHandle, getHandleState } from "@/lib/profile";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Welcome · Matinee", robots: { index: false } };

/**
 * Every sign-in lands here first (sign-in-buttons.tsx): someone who hasn't picked a username yet (a new account) chooses
 * their name and @username once; everyone else is sent straight on to `next` (which may carry a pending action).
 */
export default function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  return (
    <>
      <SiteHeader active={null} />
      <main className="flex-1">
        <Suspense fallback={<div className="mx-auto mt-24 h-[360px] w-[min(400px,calc(100%-32px))]" />}>
          <Welcome searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Welcome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const raw = Array.isArray(sp.next) ? sp.next[0] : sp.next;
  let next = safeNext(raw);
  if (next.startsWith("/welcome") || next.startsWith("/sign-in")) next = "/";
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const state = await getHandleState(db, user.id);
  if (state.chosen) redirect(next);
  const handle = state.handle ?? (await ensureHandle(db, user.id, user.name));

  return (
    <div className="mx-auto mt-12 w-[min(400px,calc(100%-32px))] min-[701px]:mt-20">
      <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em]">Welcome to Matinee</h1>
      <p className="mt-2.5 text-[15px] leading-snug text-fg-2">Pick how friends will see and find you. You can change both later in Settings.</p>
      <WelcomeForm name={user.name} handle={handle} image={user.image} next={next} />
    </div>
  );
}
