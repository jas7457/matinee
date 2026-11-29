import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { ChevronLeft } from "@/components/icons";
import { SectionSkeleton } from "@/components/library/section";
import { NotInterestedList } from "@/components/library/not-interested-list";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { listNotInterested, NOT_INTERESTED_PAGE } from "@/lib/not-interested";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Not interested · Matinee", robots: { index: false } };

export default function NotInterestedPage({ searchParams }: PageProps<"/library/not-interested">) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-12">
        <Suspense fallback={<SectionSkeleton h="h-[320px]" />}>
          <Page searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

const pageHref = (p: number) => (p > 1 ? `/library/not-interested?page=${p}` : "/library/not-interested");

/** Library → Not interested (signed in only; signed out goes to sign-in and comes back). Scoped to the session user. */
async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent("/library/not-interested")}`);
  const raw = (await searchParams).page;
  const asked = Number(Array.isArray(raw) ? raw[0] : raw);
  const { items, hasMore, total } = await listNotInterested(db, user.id, Number.isInteger(asked) && asked >= 1 ? asked : 1);
  const page = Number.isInteger(asked) && asked >= 1 ? asked : 1;
  return (
    <>
      <div className="mt-4 min-[701px]:mt-6">
        <Link href="/library" className="hit press inline-flex items-center gap-1 text-sm font-medium text-fg-3 transition-colors hover:text-fg">
          <ChevronLeft className="size-4" />
          Library
        </Link>
      </div>
      <div className="mb-2 mt-3 flex items-end gap-3.5">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">
          Not interested
          {total > 0 && <span className="num ml-2.5 text-[17px] font-medium text-fg-3">{total}</span>}
        </h1>
      </div>
      <p className="mb-6 max-w-[62ch] text-[15px] leading-normal text-fg-2">
        These stay out of At Home, In Theaters, TV, “More like this” and Watch tonight. They still show up in search, lists and profiles. Undo brings one back.
      </p>
      <div className="max-w-[760px]">
        <NotInterestedList key={page} items={items.map((i) => ({ ...i, at: i.at.toISOString() }))} />
        {(page > 1 || hasMore) && (
          <nav aria-label="Pages" className="mt-6 flex items-center justify-between text-sm font-medium">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className="hit press text-fg-2 transition-colors hover:text-fg">
                ‹ Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="num text-fg-3">
              {(page - 1) * NOT_INTERESTED_PAGE + 1}–{(page - 1) * NOT_INTERESTED_PAGE + items.length} of {total}
            </span>
            {hasMore ? (
              <Link href={pageHref(page + 1)} className="hit press text-fg-2 transition-colors hover:text-fg">
                Older ›
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </div>
    </>
  );
}
