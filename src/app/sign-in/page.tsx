import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignInButtons } from "@/components/account/sign-in-buttons";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { configuredProviders, safeNext } from "@/lib/auth-config";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in · Matinee" };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Suspense fallback={<div className="mx-auto mt-24 h-[260px] w-[min(380px,calc(100%-32px))]" />}>
          <SignIn searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function SignIn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const next = safeNext(first(sp.next));
  if (await getSessionUser()) redirect(next);
  const providers = configuredProviders();

  return (
    <div className="mx-auto mt-16 w-[min(380px,calc(100%-32px))] text-center min-[701px]:mt-24">
      <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em]">Sign in to Matinee</h1>
      <p className="mx-auto mt-2.5 max-w-[32ch] text-[15px] leading-snug text-fg-2">Shelve movies, rate and review them, and get told when the ones you want start streaming.</p>
      <div className="mt-8">
        {providers.length ? (
          <SignInButtons providers={providers} next={next} />
        ) : (
          <p className="rounded-2xl border border-line bg-s1 px-4 py-3.5 text-sm text-fg-2">Sign-in isn’t set up yet. Everything else works without an account.</p>
        )}
        {first(sp.error) && providers.length > 0 && <p role="alert" className="mt-4 text-sm text-fg-2">That sign-in didn’t work. Please try again.</p>}
      </div>
      <p className="mt-6 text-[13px] leading-relaxed text-fg-3">We only use your name, email and photo to make your account. No password, and we never post anything.</p>
    </div>
  );
}
