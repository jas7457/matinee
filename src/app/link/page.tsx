import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LinkForm } from "@/components/account/link-form";
import { SignInButtons } from "@/components/account/sign-in-buttons";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { configuredProviders } from "@/lib/auth-config";
import { normalizeCode, formatCode } from "@/lib/app-link";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in the app · Matinee", robots: { index: false } };

/**
 * "Sign in with Safari instead": the other half of the installed app's fallback (src/lib/app-link.ts). Open this page in Safari, sign in the normal way if
 * asked, type the code the app shows and approve it; the app then signs itself in.
 */
export default function LinkPage({ searchParams }: PageProps<"/link">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Suspense fallback={<div className="mx-auto mt-24 h-[260px] w-[min(380px,calc(100%-32px))]" />}>
          <Link searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Link({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const raw = Array.isArray(sp.code) ? sp.code[0] : sp.code;
  const code = normalizeCode(raw);
  const user = await getSessionUser();
  const providers = configuredProviders();
  const next = code ? `/link?code=${formatCode(code)}` : "/link";

  return (
    <div className="mx-auto mt-16 w-[min(380px,calc(100%-32px))] text-center min-[701px]:mt-24">
      <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em]">Sign in the Matinee app</h1>
      {user ? (
        <LinkForm initialCode={code ? formatCode(code) : ""} />
      ) : (
        <>
          <p className="mx-auto mt-2.5 max-w-[34ch] text-[15px] leading-snug text-fg-2">
            First sign in here, the usual way. {code ? "Then you’ll confirm signing in the app." : "Then enter the code from the app."}
          </p>
          <div className="mt-8">
            {providers.length ? <SignInButtons providers={providers} next={next} /> : <p className="text-sm text-fg-2">Sign-in isn’t set up yet.</p>}
          </div>
        </>
      )}
    </div>
  );
}
