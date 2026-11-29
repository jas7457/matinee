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
import { listNotInterested } from "@/lib/not-interested";
import { askedPage, lastPageOf } from "@/lib/not-interested-page";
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
  const asked = askedPage((await searchParams).page);
  const { items, hasMore, total } = await listNotInterested(db, user.id, asked);
  // Past the end (a stale link, or Undo emptied the last page): the last page that exists.
  const last = lastPageOf(total);
  if (asked > last) redirect(pageHref(last));
  const page = asked;
  return (
    <>
      <div className="mt-4 min-[701px]:mt-6">
        <Link href="/library" className="hit press inline-flex items-center gap-1 text-sm font-medium text-fg-3 transition-colors hover:text-fg">
          <ChevronLeft className="size-4" />
          Library
        </Link>
      </div>
      <NotInterestedList key={page} items={items.map((i) => ({ ...i, at: i.at.toISOString() }))} total={total} page={page} hasMore={hasMore} newerHref={page > 1 ? pageHref(page - 1) : null} olderHref={hasMore ? pageHref(page + 1) : null} />
    </>
  );
}
