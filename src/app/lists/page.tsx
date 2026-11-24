import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { ListPlus } from "@/components/icons";
import { ListRow } from "@/components/lists/list-ui";
import { ListsHeader } from "@/components/lists/new-list-button";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { myLists } from "@/lib/lists";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Lists · Matinee" };

export default function ListsPage({ searchParams }: PageProps<"/lists">) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-12">
        <Suspense fallback={<div className="skeleton mt-8 h-40 max-w-[760px] rounded-2xl" />}>
          <Lists searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Lists({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=/lists");
  const all = await myLists(db, user.id);
  const mine = all.filter((l) => l.role === "owner");
  const shared = all.filter((l) => l.role !== "owner");
  const sp = await searchParams;
  return (
    <>
      <ListsHeader autoOpen={(Array.isArray(sp.new) ? sp.new[0] : sp.new) === "1"} />
      {all.length === 0 ? (
        <div className="mx-auto max-w-[460px] px-5 pb-16 pt-10 text-center text-fg-2">
          <ListPlus className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
          <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Make your first list</h2>
          <p className="leading-normal">A movie night queue, your all-time ranking, picks for a friend. Lists show where each movie streams for you, with real scores.</p>
        </div>
      ) : (
        <div className="max-w-[760px] space-y-9">
          {mine.length > 0 && (
            <section aria-label="Your lists">
              <h2 className="mb-1 text-[15px] font-semibold text-[var(--heading)]">Your lists</h2>
              <ul className="divide-y divide-line border-y border-line">
                {mine.map((l) => (
                  <ListRow key={l.slug} l={l} />
                ))}
              </ul>
            </section>
          )}
          {shared.length > 0 && (
            <section aria-label="Shared with you">
              <h2 className="mb-1 text-[15px] font-semibold text-[var(--heading)]">Shared with you</h2>
              <ul className="divide-y divide-line border-y border-line">
                {shared.map((l) => (
                  <ListRow key={l.slug} l={l} showOwner />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
