import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { LibraryIntro } from "@/components/library/intro";
import { NotInterestedSection } from "@/components/library/not-interested-section";
import { ListsSection } from "@/components/library/lists-section";
import { SmartListsSection } from "@/components/library/smart-lists-section";
import { Reviews } from "@/components/library/reviews";
import { JumpNav, SectionSkeleton } from "@/components/library/section";
import { Shelves } from "@/components/library/shelves";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ContinueWatching } from "@/components/tv/continue-watching";
import { ThisWeek } from "@/components/tv/this-week";
import { legacyLibraryRedirect, parseLibraryParams } from "@/lib/library";
import { getContinueWatching } from "@/lib/tv-ui-queries";
import { getDefaults } from "@/lib/user-prefs";
import { getCountry } from "@/lib/country-db";
import { getHideRatings } from "@/lib/hide-ratings-db";

export const metadata: Metadata = { title: "Library · Matinee" };

export default function LibraryPage({ searchParams }: PageProps<"/library">) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-12">
        <Suspense fallback={<SectionSkeleton h="h-[320px]" />}>
          <Library searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

/**
 * The hub: Continue watching, This week on your shows, Shelves (the shared activity browser), Lists, Smart lists, Reviews. Signed out: what the
 * Library does, with the sign-in button.
 */
async function Library({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const [{ prefs, user }, hide, country] = await Promise.all([getDefaults(), getHideRatings(), getCountry()]);
  if (!user) return <LibraryIntro />;
  const sp = await searchParams;
  // The old "Your ratings → see all" link is the Ratings shortcut of the shelves now.
  const moved = legacyLibraryRedirect(sp);
  if (moved) redirect(moved);
  const params = parseLibraryParams(sp);
  const openNew = (Array.isArray(sp.new) ? sp.new[0] : sp.new) === "1";
  return (
    <>
      <div className="mb-4 mt-4 flex items-end gap-3.5 min-[701px]:mt-6">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">Library</h1>
      </div>
      <JumpNav />
      <Suspense fallback={null}>
        <Resume userId={user.id} />
      </Suspense>
      <Suspense fallback={null}>
        <ThisWeek userId={user.id} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton h="h-[320px]" />}>
        <Shelves userId={user.id} prefs={prefs} params={params.activity} country={country} hideRatings={hide} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton />}>
        <ListsSection userId={user.id} all={params.allLists} openNew={openNew} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton />}>
        <SmartListsSection userId={user.id} prefs={prefs} country={country} hideRatings={hide} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton />}>
        <Reviews userId={user.id} kind={params.reviewKind} />
      </Suspense>
      <Suspense fallback={null}>
        <NotInterestedSection userId={user.id} />
      </Suspense>
    </>
  );
}

/** Section 1: Continue watching (only when something is waiting). */
async function Resume({ userId }: { userId: string }) {
  const items = await getContinueWatching(db, userId, 12).catch(() => []);
  return items.length > 0 ? <ContinueWatching items={items} inline className="mb-10" /> : null;
}
