import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { Bookmark } from "@/components/icons";
import { CardSkeleton, GRID, MovieCard } from "@/components/movie-card";
import { SavedProvider } from "@/components/saved-provider";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { fmtShort } from "@/lib/format";
import { parseFilters } from "@/lib/movie-filters";
import { getDefaults } from "@/lib/user-prefs";
import { getWatchlist } from "@/lib/watchlist";

export const metadata: Metadata = { title: "Watchlist · Matinee" };

export default function WatchlistPage() {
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
          <Saved />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Saved() {
  await connection();
  const { prefs, user } = await getDefaults();
  if (!user) redirect("/sign-in?next=/watchlist");
  const entries = await getWatchlist(db, user.id, parseFilters(prefs));
  const streaming = entries.filter((e) => e.nowStreaming).length;

  return (
    <SavedProvider ids={entries.map((e) => e.movie.tmdbId)} signedIn>
      <div className="mb-5 mt-4 flex items-end gap-3.5 min-[701px]:mt-6">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">Watchlist</h1>
        {entries.length > 0 && (
          <span className="pb-1 text-sm text-fg-3">
            <b className="num font-medium text-fg-2">{entries.length}</b> {entries.length === 1 ? "movie" : "movies"}
            {streaming > 0 && (
              <>
                {" "}
                · <b className="num font-medium text-fg-2">{streaming}</b> now streaming
              </>
            )}
          </span>
        )}
      </div>
      {entries.length === 0 ? (
        <div className="mx-auto max-w-[460px] px-5 pb-16 pt-14 text-center text-fg-2">
          <Bookmark className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
          <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Nothing saved yet</h2>
          <p className="mb-6 leading-normal">Tap the bookmark on a movie to keep it here. If it isn’t streaming yet, we’ll tell you the day it is.</p>
          <Link href="/" className="btn btn-primary">
            Find a movie
          </Link>
        </div>
      ) : (
        <div className={GRID}>
          {entries.map((e, i) => (
            <MovieCard
              key={e.movie.tmdbId}
              movie={e.movie}
              priority={i < 6}
              note={`Added ${fmtShort(e.addedAt.toISOString().slice(0, 10))}`}
              chip={e.nowStreaming ? { label: "Now streaming", highlight: true } : e.movie.where.length > 0 ? undefined : { label: "Not streaming yet" }}
            />
          ))}
        </div>
      )}
    </SavedProvider>
  );
}
