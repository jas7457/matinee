import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { Bookmark } from "@/components/icons";
import { CardSkeleton, GRID, MovieCard } from "@/components/movie-card";
import { ShowCard } from "@/components/show-card";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { fmtShort, usDay } from "@/lib/format";
import { fmtStars } from "@/lib/limits";
import { parseFilters } from "@/lib/movie-filters";
import { SHELF_LABEL, SHELF_SLUG, shelfFromSlug, shelvesFor, type Shelf } from "@/lib/shelves";
import { keyStates } from "@/lib/title-key";
import { getShelf, getShowShelf, shelfCounts } from "@/lib/titles";
import { getContinueWatching, getProgressLines } from "@/lib/tv-ui-queries";
import { seasonProgressLine } from "@/lib/tv-ui";
import { ContinueWatching } from "@/components/tv/continue-watching";
import { ThisWeek } from "@/components/tv/this-week";
import { getDefaults } from "@/lib/user-prefs";

export const metadata: Metadata = { title: "My library · Matinee" };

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
  stopped: { title: "Nothing here", text: "Shows you drop partway end up here." },
};
const EMPTY_TV: Record<Shelf, { title: string; text: string }> = {
  want_to_watch: { title: "Nothing to watch yet", text: "Tap “Want to watch” on a show to keep it here." },
  watching: { title: "Nothing in progress", text: "Move a show here while you’re partway through it." },
  watched: { title: "Nothing watched yet", text: "Mark shows as watched, or rate them, to build your list." },
  stopped: { title: "Nothing dropped", text: "Shows you stopped watching partway end up here." },
};

async function Shelves({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { prefs, user } = await getDefaults();
  if (!user) redirect("/sign-in?next=/library");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  // Movies or TV.
  const media = one(sp.type) === "tv" ? "tv" : "movie";
  const tv = media === "tv";
  const shelf = shelfFromSlug(one(sp.shelf), media);
  const t = parseFilters(prefs);
  const [counts, entries, shows] = await Promise.all([
    shelfCounts(db, user.id, media),
    tv ? Promise.resolve([]) : getShelf(db, user.id, shelf, t),
    tv ? getShowShelf(db, user.id, shelf, t) : Promise.resolve([]),
  ]);
  // TV: how far through each show (cached episodes only), and "Continue watching".
  const [lines, resume] = tv
    ? await Promise.all([getProgressLines(db, user.id, shows.map((e) => e.show.tmdbId)).catch(() => new Map()), getContinueWatching(db, user.id, 12).catch(() => [])])
    : [new Map<number, never>(), []];
  const initial: Record<number, ClientTitle> = tv
    ? keyStates(Object.fromEntries(shows.map((e) => [e.show.tmdbId, { status: e.status, rating: e.rating, episodes: lines.get(e.show.tmdbId)?.totalWatched }])), "tv")
    : Object.fromEntries(entries.map((e) => [e.movie.tmdbId, { status: e.status, rating: e.rating }]));
  const streaming = entries.filter((e) => e.nowStreaming).length;
  const total = tv ? shows.length : entries.length;
  const href = (s: Shelf) => {
    const q = new URLSearchParams();
    if (tv) q.set("type", "tv");
    if (s !== "want_to_watch") q.set("shelf", SHELF_SLUG[s]);
    const qs = q.toString();
    return qs ? `/library?${qs}` : "/library";
  };
  const pill = (on: boolean) => `flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${on ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`;
  const date = (d: Date) => fmtShort(usDay(d));

  return (
    <TitlesProvider initial={initial} signedIn>
      <div className="mb-4 mt-4 flex items-end gap-3.5 min-[701px]:mt-6">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">{tv ? "My TV shows" : "My movies"}</h1>
        <nav aria-label="Movies or TV" className="ml-auto flex gap-2 pb-0.5">
          <Link href="/library" aria-current={!tv ? "page" : undefined} className={pill(!tv)}>
            Movies
          </Link>
          <Link href="/library?type=tv" aria-current={tv ? "page" : undefined} className={pill(tv)}>
            TV
          </Link>
        </nav>
      </div>
      {tv && resume.length > 0 && (
        <ContinueWatching items={resume} inline className="mb-8" />
      )}
      {tv && <ThisWeek userId={user.id} />}
      <nav aria-label="Shelves" className="no-scrollbar mb-6 flex gap-2 overflow-x-auto border-b border-line pb-3">
        {shelvesFor(media).map((s) => (
          <Link key={s} href={href(s)} aria-current={s === shelf ? "page" : undefined} className={pill(s === shelf)}>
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
      {total === 0 ? (
        <div className="mx-auto max-w-[460px] px-5 pb-16 pt-10 text-center text-fg-2">
          <Bookmark className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
          <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">{(tv ? EMPTY_TV : EMPTY)[shelf].title}</h2>
          <p className="mb-6 leading-normal">{(tv ? EMPTY_TV : EMPTY)[shelf].text}</p>
          <Link href={tv ? "/tv" : "/"} className="btn btn-primary">
            {tv ? "Find a show" : "Find a movie"}
          </Link>
        </div>
      ) : (
        <div className={GRID}>
          {shows.map((e, i) => {
            const rated = e.rating ? ` · ${fmtStars(e.rating)}★` : "";
            const note =
              e.status === "want_to_watch" ? `Added ${date(e.addedAt)}` : e.status === "watching" ? `Started ${date(e.statusChangedAt)}` : e.status === "stopped" ? `Stopped ${date(e.statusChangedAt)}${rated}` : `Watched ${date(e.watchedAt ?? e.statusChangedAt)}${rated}`;
            // Watching / Stopped: "S3 · 4 of 10" and a bar instead of the date.
            const line = lines.get(e.show.tmdbId);
            const tracking = line && line.totalWatched > 0 && (e.status === "watching" || e.status === "stopped");
            return <ShowCard key={e.show.tmdbId} show={e.show} priority={i < 6} note={tracking ? seasonProgressLine(line) : note} progress={tracking ? line.pct : undefined} />;
          })}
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
