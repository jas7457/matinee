import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { Bookmark } from "@/components/icons";
import { CardSkeleton, GRID, MovieCard } from "@/components/movie-card";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { fmtShort } from "@/lib/format";
import { fmtStars } from "@/lib/limits";
import { parseFilters } from "@/lib/movie-filters";
import { SHELF_LABEL, SHELF_SLUG, SHELVES, shelfFromSlug, type Shelf } from "@/lib/shelves";
import { getShelf, shelfCounts } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";

export const metadata: Metadata = { title: "My movies · Matinee" };

export default function LibraryPage({ searchParams }: PageProps<"/library">) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1">
        <Suspense
          fallback={
            <div className={`${GRID} mt-10`}>
              {Array.from({ length: 6 }, (_, i) => (
                <CardSkeleton key={i} />
              ))}
            </div>
          }
        >
          <Shelves searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

const EMPTY: Record<Shelf, { title: string; text: string }> = {
  want_to_watch: { title: "Nothing to watch yet", text: "Tap “Want to watch” on a movie to keep it here. If it isn’t streaming yet, we’ll tell you the day it is." },
  watching: { title: "Nothing in progress", text: "Move a movie here while you’re partway through it." },
  watched: { title: "Nothing watched yet", text: "Mark movies as watched, or rate them, to build your list." },
};

async function Shelves({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { prefs, user } = await getDefaults();
  if (!user) redirect("/sign-in?next=/library");
  const raw = (await searchParams).shelf;
  const shelf = shelfFromSlug(Array.isArray(raw) ? raw[0] : raw);
  const [counts, entries] = await Promise.all([shelfCounts(db, user.id), getShelf(db, user.id, shelf, parseFilters(prefs))]);
  const initial: Record<number, ClientTitle> = Object.fromEntries(entries.map((e) => [e.movie.tmdbId, { status: e.status, rating: e.rating }]));
  const streaming = entries.filter((e) => e.nowStreaming).length;
  const date = (d: Date) => fmtShort(d.toISOString().slice(0, 10));

  return (
    <TitlesProvider initial={initial} signedIn>
      <div className="mb-4 mt-4 flex items-end gap-3.5 min-[701px]:mt-6">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">My movies</h1>
      </div>
      <nav aria-label="Shelves" className="no-scrollbar mb-6 flex gap-2 overflow-x-auto border-b border-line pb-3">
        {SHELVES.map((s) => (
          <Link
            key={s}
            href={s === "want_to_watch" ? "/library" : `/library?shelf=${SHELF_SLUG[s]}`}
            aria-current={s === shelf ? "page" : undefined}
            className={`flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${s === shelf ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
          >
            {SHELF_LABEL[s]}
            <span className={`num text-[13px] ${s === shelf ? "text-bg/70" : "text-fg-3"}`}>{counts[s]}</span>
          </Link>
        ))}
        {shelf === "want_to_watch" && streaming > 0 && (
          <span className="ml-auto flex shrink-0 items-center whitespace-nowrap pl-3 text-sm text-fg-3">
            <b className="num mr-1 font-medium text-fg-2">{streaming}</b> now streaming
          </span>
        )}
      </nav>
      {entries.length === 0 ? (
        <div className="mx-auto max-w-[460px] px-5 pb-16 pt-10 text-center text-fg-2">
          <Bookmark className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
          <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">{EMPTY[shelf].title}</h2>
          <p className="mb-6 leading-normal">{EMPTY[shelf].text}</p>
          <Link href="/" className="btn btn-primary">
            Find a movie
          </Link>
        </div>
      ) : (
        <div className={GRID}>
          {entries.map((e, i) => {
            const rated = e.rating ? ` · ${fmtStars(e.rating)}★` : "";
            const note =
              e.status === "want_to_watch" ? `Added ${date(e.addedAt)}` : e.status === "watching" ? `Started ${date(e.statusChangedAt)}` : `Watched ${date(e.watchedAt ?? e.statusChangedAt)}${rated}`;
            return (
              <MovieCard
                key={e.movie.tmdbId}
                movie={e.movie}
                priority={i < 6}
                note={note}
                chip={e.nowStreaming ? { label: "Now streaming", highlight: true } : e.status === "want_to_watch" && e.movie.where.length === 0 ? { label: "Not streaming yet" } : undefined}
              />
            );
          })}
        </div>
      )}
    </TitlesProvider>
  );
}
