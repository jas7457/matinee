import Link from "next/link";
import { db } from "@/db";
import { Bookmark } from "@/components/icons";
import { GRID, MovieCard } from "@/components/movie-card";
import { ScrollFade } from "@/components/scroll-fade";
import { ScrollToCurrent } from "@/components/scroll-to-current";
import { ShowCard } from "@/components/show-card";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { searchNotInterested } from "@/lib/search-not-interested";
import { hydrateActivity, loadActivity } from "@/lib/activity";
import {
  ACTIVITY_MEDIA,
  ACTIVITY_PAGE,
  RESET_FILTERS,
  activityCounts,
  activityGenres,
  activityHref,
  activityNote,
  applyActivityView,
  filtersActive,
  guardActivityParams,
  shelvesOf,
  type ActivityBase,
  type ActivityGuard,
  type ActivityParams,
  type ActivityShelf,
  type ActivityTitle,
} from "@/lib/activity-view";
import { todayIn, type CountryCode } from "@/lib/countries";
import { watchedAmong } from "@/lib/lists";
import { applyHideRatings, parseFilters } from "@/lib/movie-filters";
import type { Prefs } from "@/lib/prefs";
import { SHELF_LABEL, type Shelf } from "@/lib/shelves";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { seasonProgressLine } from "@/lib/tv-ui";
import { getProgressLines, type ShowProgressLine } from "@/lib/tv-ui-queries";
import { ActivityToolbar } from "./activity-toolbar";

const pill = (on: boolean) =>
  `hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${on ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`;

type Copy = { title: string; text: string };
/** What an empty shelf of MINE says (a friend's says who hasn't added anything). */
const EMPTY: Record<Shelf, Copy> = {
  want_to_watch: { title: "Nothing to watch yet", text: "Tap “Want to watch” on a movie or show to keep it here. If it isn’t streaming yet, we’ll tell you the day it is." },
  watching: { title: "Nothing in progress", text: "Move a movie or show here while you’re partway through it." },
  watched: { title: "Nothing watched yet", text: "Mark movies and shows as watched, or rate them, to build your list." },
  stopped: { title: "Nothing dropped", text: "Shows you stopped watching partway end up here." },
};

const unitOf = (media: ActivityParams["media"]) => (media === "movie" ? "movies" : media === "tv" ? "shows" : "titles");

/** The light rows of a person's titles for the browser (what `params` needs: service keys only for "On my services"). */
export function loadShelves({ viewerId, ownerId, prefs, params, country, hideRatings = false }: { viewerId: string; ownerId: string; prefs: Prefs; params: ActivityParams; /** The viewer's country (availability and dates). */ country: CountryCode; /** "Hide ratings": no scores, and nobody else's stars. */ hideRatings?: boolean }): Promise<ActivityTitle[]> {
  return loadActivity(db, viewerId, ownerId, applyHideRatings(parseFilters(prefs), hideRatings), { services: params.mine, country });
}

/**
 * Shelves of titles, the same for my Library and for a friend's profile: shelf pills with counts, the Media switch, the toolbar (search,
 * Rating, Genre, Released, Length, On my services, and on a friend Seen by me, Sort), the poster grid and "Show more". Server component:
 * `rows` are the light rows `loadShelves` read (only what the viewer may see), `applyActivityView` filters and orders them, and only the
 * titles on screen get card data (`hydrateActivity`). The URL holds the view.
 */
export async function ActivityBrowser({ rows: all, ownerId, ownerName, viewerId, prefs, params: raw, base, country, hideRatings = false }: { country: CountryCode; rows: ActivityTitle[]; ownerId: string; ownerName: string; viewerId: string; prefs: Prefs; params: ActivityParams; base: ActivityBase; /** "Hide ratings": no scores, no score sorts, and on somebody else's shelves no stars and no rating sorts or filters. */ hideRatings?: boolean }) {
  const self = ownerId === viewerId;
  const guard: ActivityGuard = { hideRatings, self };
  // "Seen by me" says nothing on my own shelves: whatever the URL says, it is off there. A spoiler-free user's score sort (and a friend's rating sort / filters) is ignored.
  const params: ActivityParams = guardActivityParams(self ? { ...raw, seen: "any" } : raw, guard);
  const t = applyHideRatings(parseFilters(prefs), hideRatings);
  const seen = !self && params.seen !== "any" ? await watchedAmong(db, viewerId, all) : new Set<number>();
  const ctx = { myServices: t.services, seen, thisYear: new Date().getFullYear() };
  const counts = activityCounts(all, params.media);
  const filtered = applyActivityView(all, params, ctx);
  const shelfSize = params.shelf === "all" ? counts.all : counts.shelves[params.shelf];
  const genres = activityGenres(all, params);
  const today = todayIn(country);
  const href = (patch: Partial<ActivityParams>) => activityHref(base, params, patch, guard);

  // Card data for the page that is shown only.
  const rows = await hydrateActivity(db, filtered.slice(0, params.n), t, country);
  const showIds = rows.filter((r) => r.mediaType === "tv").map((r) => r.tmdbId);
  // The bookmark on each card shows MY shelf for that title (the viewer's, also on a friend's profile): on my own shelves that is the row itself.
  const initial: Record<number, ClientTitle> = {};
  let lines = new Map<number, ShowProgressLine>();
  if (self) {
    for (const r of rows) initial[r.key] = { status: r.status, rating: r.rating };
    lines = await getProgressLines(db, viewerId, showIds).catch(() => new Map());
  } else {
    const [ms, ss] = await Promise.all([
      getTitleStates(db, viewerId, rows.filter((r) => r.mediaType === "movie").map((r) => r.tmdbId)).catch(() => ({})),
      getTitleStates(db, viewerId, showIds, "tv").catch(() => ({})),
    ]);
    Object.assign(initial, ms, keyStates(ss, "tv"));
  }
  // Shelves keep titles the viewer marked "Not interested" (with the marker): the card menu must know them.
  const skipped = await searchNotInterested(viewerId, rows.filter((r) => r.mediaType === "movie").map((r) => r.tmdbId), showIds);
  for (const r of rows) if (r.mediaType === "tv" && lines.get(r.tmdbId)) initial[-r.tmdbId] = { ...initial[-r.tmdbId], episodes: lines.get(r.tmdbId)!.totalWatched };

  const mixed = params.media === "all";
  const streaming = self && params.shelf === "want_to_watch" ? filtered.filter((e) => e.nowStreaming).length : 0;
  const media = (
    <nav aria-label="Movies or TV" className="flex shrink-0 gap-1.5">
      {ACTIVITY_MEDIA.map((m) => (
        <Link key={m.key} href={href({ media: m.key })} scroll={false} aria-current={m.key === params.media ? "page" : undefined} className={pill(m.key === params.media)}>
          {m.label}
        </Link>
      ))}
    </nav>
  );
  const shelfPill = (key: ActivityShelf, label: string, n: number) => (
    <Link key={key} href={href({ shelf: key })} scroll={false} aria-current={key === params.shelf ? "page" : undefined} className={pill(key === params.shelf)}>
      {label}
      <span className={`num text-[13px] ${key === params.shelf ? "text-bg/70" : "text-fg-3"}`}>{n}</span>
    </Link>
  );

  return (
    <div>
      <div className="mb-3 flex items-center gap-3 border-b border-line pb-3">
        <nav aria-label="Shelves" className="pill-row fade-x no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto">
          <ScrollToCurrent />
          <ScrollFade />
          {params.shelf === "all" && shelfPill("all", "All shelves", counts.all)}
          {shelvesOf(params.media).map((s) => shelfPill(s, SHELF_LABEL[s], counts.shelves[s]))}
          {streaming > 0 && (
            <span className="ml-auto flex shrink-0 items-center whitespace-nowrap pl-3 text-sm text-fg-3 max-[700px]:hidden">
              <b className="num mr-1 font-medium text-fg-2">{streaming}</b> now streaming
            </span>
          )}
        </nav>
        <div className="max-[700px]:hidden">{media}</div>
      </div>
      {all.length > 0 && <ActivityToolbar base={base} params={params} genres={genres} total={filtered.length} size={shelfSize} unit={unitOf(params.media)} isSelf={self} hideRatings={hideRatings} lead={media} />}

      {filtered.length === 0 ? (
        filtersActive(params) ? (
          <div className="mx-auto max-w-[460px] px-5 pb-6 pt-6 text-center text-fg-2">
            <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">No {unitOf(params.media) === "titles" ? "titles" : unitOf(params.media)} match</h3>
            <p className="mb-5 leading-normal">Nothing on this shelf fits those filters.</p>
            <Link href={href(RESET_FILTERS)} scroll={false} className="btn btn-text">
              Reset filters
            </Link>
          </div>
        ) : (
          <Empty self={self} name={ownerName} params={params} />
        )
      ) : (
        <TitlesProvider initial={initial} signedIn hideRatings={hideRatings} notInterested={skipped}>
          <div className={GRID}>
            {rows.map((r, i) => {
              const line = r.show ? lines.get(r.tmdbId) : undefined;
              // My Watching / Stopped shows: "S3 · 4 of 10" and a bar instead of the date (unless the sort says otherwise).
              const tracking = self && !!line && line.totalWatched > 0 && (r.status === "watching" || r.status === "stopped") && (params.sort === "recent" || params.sort === "watched");
              const note = tracking ? seasonProgressLine(line) : activityNote(r, params.sort, today);
              return r.show ? (
                <ShowCard key={r.key} show={r.show} priority={i < 6} chip={mixed ? { label: "TV" } : undefined} note={note} progress={tracking ? line.pct : undefined} />
              ) : (
                <MovieCard
                  key={r.key}
                  movie={r.movie}
                  priority={i < 6}
                  note={note}
                  chip={self && r.nowStreaming ? { label: "Now streaming", highlight: true } : self && r.status === "want_to_watch" && r.movie.where.length === 0 ? { label: "Not streaming yet" } : undefined}
                />
              );
            })}
          </div>
          {filtered.length > params.n && (
            <div className="mt-6">
              <Link href={href({ n: params.n + ACTIVITY_PAGE })} scroll={false} className="btn btn-text">
                Show more <span className="num text-fg-3">{filtered.length - params.n} left</span>
              </Link>
            </div>
          )}
        </TitlesProvider>
      )}
    </div>
  );
}

function Empty({ self, name, params }: { self: boolean; name: string; params: ActivityParams }) {
  const shelf: Shelf | null = params.shelf === "all" ? null : params.shelf;
  const copy = shelf ? EMPTY[shelf] : { title: "Nothing here yet", text: "Shelve and rate movies and shows and they show up here." };
  const noun = params.media === "movie" ? "movies" : params.media === "tv" ? "shows" : "titles";
  return (
    <div className="mx-auto max-w-[460px] px-5 pb-6 pt-6 text-center text-fg-2">
      <Bookmark className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
      <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">{self ? copy.title : shelf ? `Nothing on ${SHELF_LABEL[shelf]}` : "Nothing here yet"}</h3>
      <p className="mb-5 leading-normal">{self ? copy.text : `${name} hasn’t added any ${noun} here yet.`}</p>
      {self && (
        <div className="flex justify-center gap-2">
          {params.media !== "tv" && shelf !== "stopped" && (
            <Link href="/" className="btn btn-text">
              Find a movie
            </Link>
          )}
          {params.media !== "movie" && (
            <Link href="/tv" className="btn btn-text">
              Find a show
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
