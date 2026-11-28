import Link from "next/link";
import { db } from "@/db";
import { Bookmark } from "@/components/icons";
import { ScrollToCurrent } from "@/components/scroll-to-current";
import { ScrollFade } from "@/components/scroll-fade";
import { GRID, MovieCard } from "@/components/movie-card";
import { ShowCard } from "@/components/show-card";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { fmtShort, usDay } from "@/lib/format";
import { fmtStars } from "@/lib/limits";
import {
  LIBRARY_MEDIA,
  SHELF_CAP,
  mergeShelf,
  shelfHref,
  shelvesOf,
  sortShelf,
  type LibraryParams,
} from "@/lib/library";
import { parseFilters } from "@/lib/movie-filters";
import { SHELF_LABEL, type Shelf } from "@/lib/shelves";
import { keyStates } from "@/lib/title-key";
import {
  getShelf,
  getShowShelf,
  shelfCounts,
  type ShelfEntry,
  type ShowShelfEntry,
} from "@/lib/titles";
import { seasonProgressLine } from "@/lib/tv-ui";
import { getProgressLines } from "@/lib/tv-ui-queries";
import type { Prefs } from "@/lib/prefs";
import { Section } from "./section";
import { ShelfSortPicker } from "./shelf-sort";

type Copy = { title: string; text: string };
const EMPTY: Record<"all" | "movie" | "tv", Record<Shelf, Copy>> = {
  all: {
    want_to_watch: {
      title: "Nothing to watch yet",
      text: "Tap “Want to watch” on a movie or show to keep it here. If it isn’t streaming yet, we’ll tell you the day it is.",
    },
    watching: {
      title: "Nothing in progress",
      text: "Move a movie or show here while you’re partway through it.",
    },
    watched: {
      title: "Nothing watched yet",
      text: "Mark movies and shows as watched, or rate them, to build your list.",
    },
    stopped: {
      title: "Nothing dropped",
      text: "Shows you stopped watching partway end up here.",
    },
  },
  movie: {
    want_to_watch: {
      title: "Nothing to watch yet",
      text: "Tap “Want to watch” on a movie to keep it here. If it isn’t streaming yet, we’ll tell you the day it is.",
    },
    watching: {
      title: "Nothing in progress",
      text: "Move a movie here while you’re partway through it.",
    },
    watched: {
      title: "Nothing watched yet",
      text: "Mark movies as watched, or rate them, to build your list.",
    },
    stopped: {
      title: "Nothing here",
      text: "Shows you drop partway end up here.",
    },
  },
  tv: {
    want_to_watch: {
      title: "Nothing to watch yet",
      text: "Tap “Want to watch” on a show to keep it here.",
    },
    watching: {
      title: "Nothing in progress",
      text: "Move a show here while you’re partway through it.",
    },
    watched: {
      title: "Nothing watched yet",
      text: "Mark shows as watched, or rate them, to build your list.",
    },
    stopped: {
      title: "Nothing dropped",
      text: "Shows you stopped watching partway end up here.",
    },
  },
};

type Row = {
  statusChangedAt: Date;
  addedAt: Date;
  streamDate: string | null;
} & ({ kind: "movie"; e: ShelfEntry } | { kind: "tv"; e: ShowShelfEntry });

const pill = (on: boolean) =>
  `hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${on ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`;
const date = (d: Date) => fmtShort(usDay(d));

/** Section 3: Want to watch / Watching / Watched / Stopped, with an All · Movies · TV switch (TV-only: Stopped). */
export async function Shelves({
  userId,
  prefs,
  params,
}: {
  userId: string;
  prefs: Prefs;
  params: LibraryParams;
}) {
  const { media, shelf, allShelf, sort } = params;
  const t = parseFilters(prefs);
  const withMovies = media !== "tv";
  const withTv = media !== "movie";
  const [mc, tc, movieRows, showRows] = await Promise.all([
    withMovies ? shelfCounts(db, userId, "movie") : null,
    withTv ? shelfCounts(db, userId, "tv") : null,
    withMovies && shelf !== "stopped"
      ? getShelf(db, userId, shelf, t)
      : Promise.resolve([] as ShelfEntry[]),
    withTv
      ? getShowShelf(db, userId, shelf, t)
      : Promise.resolve([] as ShowShelfEntry[]),
  ]);
  const count = (s: Shelf) => (mc?.[s] ?? 0) + (tc?.[s] ?? 0);
  const all: Row[] = sortShelf(
    mergeShelf<Row>(
      movieRows.map((e) => ({
        kind: "movie" as const,
        e,
        statusChangedAt: e.statusChangedAt,
        addedAt: e.addedAt,
        streamDate: e.streamDate,
      })),
      showRows.map((e) => ({
        kind: "tv" as const,
        e,
        statusChangedAt: e.statusChangedAt,
        addedAt: e.addedAt,
        streamDate: e.streamDate,
      })),
    ),
    sort,
  );
  const today = usDay(new Date());
  // The card note says the date the shelf is sorted by.
  const sortNote = (r: Row): string | null => {
    if (sort === "added") return `Added ${date(r.addedAt)}`;
    if (sort === "streaming") {
      if (!r.streamDate)
        return r.kind === "tv" ? "No date yet" : "Not streaming yet";
      const d = fmtShort(r.streamDate);
      if (r.kind === "tv")
        return r.streamDate > today ? `New season ${d}` : `Latest season ${d}`;
      return r.streamDate > today ? `Streaming ${d}` : `Streaming since ${d}`;
    }
    return null;
  };
  const rows = allShelf ? all : all.slice(0, SHELF_CAP);
  // TV: how far through each show the viewer is (cached episodes only).
  const shownShows = rows.flatMap((r) =>
    r.kind === "tv" ? [r.e.show.tmdbId] : [],
  );
  const lines = await getProgressLines(db, userId, shownShows).catch(
    () => new Map(),
  );
  const initial: Record<number, ClientTitle> = {};
  for (const r of rows) {
    if (r.kind === "movie")
      initial[r.e.movie.tmdbId] = { status: r.e.status, rating: r.e.rating };
    else
      Object.assign(
        initial,
        keyStates(
          {
            [r.e.show.tmdbId]: {
              status: r.e.status,
              rating: r.e.rating,
              episodes: lines.get(r.e.show.tmdbId)?.totalWatched,
            },
          },
          "tv",
        ),
      );
  }
  const streaming = movieRows.filter((e) => e.nowStreaming).length;
  const mixed = media === "all";
  const copy = EMPTY[media][shelf];

  return (
    <Section
      id="shelves"
      title="Shelves"
      action={
        <nav aria-label="Movies or TV" className="flex gap-1.5">
          {LIBRARY_MEDIA.map((m) => (
            <Link
              key={m.key}
              href={shelfHref(m.key, shelf, { sort })}
              scroll={false}
              aria-current={m.key === media ? "page" : undefined}
              className={pill(m.key === media)}
            >
              {m.label}
            </Link>
          ))}
        </nav>
      }
    >
      <div className="mb-6 flex items-center gap-2 border-b border-line pb-3">
        <nav
          aria-label="Shelves"
          className="pill-row fade-x no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto"
        >
          <ScrollToCurrent />
          <ScrollFade />
          {shelvesOf(media).map((s) => (
            <Link
              key={s}
              href={shelfHref(media, s, { sort })}
              scroll={false}
              aria-current={s === shelf ? "page" : undefined}
              className={pill(s === shelf)}
            >
              {SHELF_LABEL[s]}
              <span
                className={`num text-[13px] ${s === shelf ? "text-bg/70" : "text-fg-3"}`}
              >
                {count(s)}
              </span>
            </Link>
          ))}
          {shelf === "want_to_watch" && streaming > 0 && (
            <span className="ml-auto flex shrink-0 items-center whitespace-nowrap pl-3 text-sm text-fg-3 max-[700px]:hidden">
              <b className="num mr-1 font-medium text-fg-2">{streaming}</b> now
              streaming
            </span>
          )}
        </nav>
        {all.length > 1 && (
          <ShelfSortPicker
            media={media}
            shelf={shelf}
            all={allShelf}
            sort={sort}
          />
        )}
      </div>
      {all.length === 0 ? (
        <div className="mx-auto max-w-[460px] px-5 pb-6 pt-6 text-center text-fg-2">
          <Bookmark
            className="mx-auto mb-[18px] size-12 text-fg-3"
            strokeWidth={1.25}
          />
          <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">
            {copy.title}
          </h3>
          <p className="mb-5 leading-normal">{copy.text}</p>
          <div className="flex justify-center gap-2">
            {media !== "tv" && shelf !== "stopped" && (
              <Link href="/" className="btn btn-text">
                Find a movie
              </Link>
            )}
            {media !== "movie" && (
              <Link href="/tv" className="btn btn-text">
                Find a show
              </Link>
            )}
          </div>
        </div>
      ) : (
        <TitlesProvider initial={initial} signedIn>
          <div className={GRID}>
            {rows.map((r, i) => {
              const e = r.e;
              const rated = e.rating ? ` · ${fmtStars(e.rating)}★` : "";
              if (r.kind === "tv") {
                const s = r.e;
                const note =
                  s.status === "want_to_watch"
                    ? `Added ${date(s.addedAt)}`
                    : s.status === "watching"
                      ? `Started ${date(s.statusChangedAt)}`
                      : s.status === "stopped"
                        ? `Stopped ${date(s.statusChangedAt)}${rated}`
                        : `Watched ${date(s.watchedAt ?? s.statusChangedAt)}${rated}`;
                // Watching / Stopped: "S3 · 4 of 10" and a bar instead of the date.
                const line = lines.get(s.show.tmdbId);
                const tracking =
                  line &&
                  line.totalWatched > 0 &&
                  (s.status === "watching" || s.status === "stopped");
                return (
                  <ShowCard
                    key={`tv-${s.show.tmdbId}`}
                    show={s.show}
                    priority={i < 6}
                    chip={mixed ? { label: "TV" } : undefined}
                    note={
                      sortNote(r) ??
                      (tracking ? seasonProgressLine(line) : note)
                    }
                    progress={tracking ? line.pct : undefined}
                  />
                );
              }
              const m = r.e;
              const note =
                m.status === "want_to_watch"
                  ? `Added ${date(m.addedAt)}`
                  : m.status === "watching"
                    ? `Started ${date(m.statusChangedAt)}`
                    : `Watched ${date(m.watchedAt ?? m.statusChangedAt)}${rated}`;
              return (
                <MovieCard
                  key={`m-${m.movie.tmdbId}`}
                  movie={m.movie}
                  priority={i < 6}
                  note={sortNote(r) ?? note}
                  chip={
                    m.nowStreaming
                      ? { label: "Now streaming", highlight: true }
                      : m.status === "want_to_watch" &&
                          m.movie.where.length === 0
                        ? { label: "Not streaming yet" }
                        : undefined
                  }
                />
              );
            })}
          </div>
          {!allShelf && all.length > SHELF_CAP && (
            <div className="mt-6">
              <Link
                href={shelfHref(media, shelf, { all: true, sort })}
                scroll={false}
                className="btn btn-text"
              >
                Show all {all.length}
              </Link>
            </div>
          )}
        </TitlesProvider>
      )}
    </Section>
  );
}
