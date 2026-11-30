import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { ListActionsBar } from "@/components/lists/list-actions-bar";
import { ListItems, type ItemView } from "@/components/lists/list-items";
import { ListToolbar } from "@/components/lists/list-toolbar";
import { ListPeople } from "@/components/lists/list-people";
import { ListCover, VisibilityBadge } from "@/components/lists/list-ui";
import { Film } from "@/components/icons";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { SiteFooter } from "@/components/site-footer";
import { TabOverride } from "@/components/nav/tab-override";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { searchNotInterested } from "@/lib/search-not-interested";
import { authEnabled } from "@/lib/auth-config";
import { canEditNote, canRemoveItem } from "@/lib/list-access";
import { applyListView, filtersActive, genreCounts, listUnit, parseListParams, ranksOf, unitLabel, type ViewEntry } from "@/lib/list-view";
import { getListEntries, getListView, watchedAmong, type ListEntry } from "@/lib/lists";
import { applyHideRatings, parseFilters } from "@/lib/movie-filters";
import { getCountry } from "@/lib/country-db";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { SLUG_RE } from "@/lib/list-validation";
import { getSessionUser } from "@/lib/session";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata({ params, searchParams }: PageProps<"/l/[slug]">): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const k = one((await searchParams).k);
  const base: Metadata = { title: "List · Matinee", robots: { index: false, follow: false } };
  if (!SLUG_RE.test(slug)) return base;
  try {
    // The tab title is for the person looking; the link preview is what a signed-out crawler may see.
    const me = await getSessionUser();
    const [mine, anon] = await Promise.all([getListView(db, me?.id ?? null, slug, k), me ? getListView(db, null, slug, k) : null]);
    const crawlerView = me ? anon : mine;
    const title = mine ? `${mine.list.name} · Matinee` : "List · Matinee";
    const og = crawlerView
      ? { title: crawlerView.list.name, description: `${crawlerView.itemCount} ${crawlerView.itemCount === 1 ? "movie" : "movies"} · a list by ${crawlerView.owner.name} on Matinee`, images: [{ url: `/l/${slug}/og${k ? `?k=${encodeURIComponent(k)}` : ""}`, width: 1200, height: 630 }] }
      : { title: "A list on Matinee", description: "Movie lists with where to watch, real scores and friends.", images: [{ url: `/l/${slug}/og`, width: 1200, height: 630 }] };
    return { ...base, title, openGraph: { ...og, type: "website" }, twitter: { card: "summary_large_image", title: og.title, description: og.description, images: og.images.map((i) => i.url) } };
  } catch {
    return base;
  }
}

export default function ListPage({ params, searchParams }: PageProps<"/l/[slug]">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1 pb-12">
        <Suspense
          fallback={
            <div className="wrap">
              <div className="skeleton mt-4 h-[128px] rounded-2xl min-[701px]:h-[196px]" />
              <div className="skeleton mt-6 h-9 w-1/2 rounded" />
              <div className={`${GRID} mt-10`}>
                {Array.from({ length: 5 }, (_, i) => (
                  <CardSkeleton key={i} />
                ))}
              </div>
            </div>
          }
        >
          <ListBody params={params} searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

function Unavailable() {
  return (
    <div className="wrap flex flex-col items-center py-24 text-center">
      <Film className="mb-5 size-12 text-fg-3" strokeWidth={1.25} />
      <h1 className="text-[26px] font-semibold tracking-[-0.02em]">This list isn’t available</h1>
      <p className="mt-3 max-w-[44ch] text-fg-2">It may be private, or the link may have changed. Ask whoever shared it for a new link.</p>
      <Link href="/" className="btn btn-primary mt-7">
        Back to what’s on
      </Link>
    </div>
  );
}

async function ListBody({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { slug } = await params;
  const sp = await searchParams;
  const kRaw = one(sp.k);
  const [{ prefs, user }, hide, country] = await Promise.all([getDefaults(), getHideRatings(), getCountry()]);
  const view = SLUG_RE.test(slug) ? await getListView(db, user?.id ?? null, slug, kRaw) : null;
  if (!view) {
    // Signed out: it may be a friends-only list or a link they have to sign in for. Sign in first, then decide.
    if (!user && authEnabled()) {
      const next = `/l/${slug}${kRaw ? `?k=${encodeURIComponent(kRaw)}` : ""}`;
      redirect(`/sign-in?next=${encodeURIComponent(next)}`);
    }
    return <Unavailable />;
  }

  const f = applyHideRatings(parseFilters(prefs), hide);
  const entries: ListEntry[] = await getListEntries(db, slug, user?.id ?? null, f, country);
  const watched = user ? await watchedAmong(db, user.id, entries) : new Set<number>();
  const params2 = parseListParams(sp, hide);
  const thisYear = new Date().getFullYear();
  const filtered = applyListView(entries as (ListEntry & ViewEntry)[], params2, { myServices: f.services, watched, thisYear });
  const shown = filtered.slice(0, params2.n);
  const ranks = ranksOf(entries);
  const { list, access } = view;
  const inOrder = params2.sort === "list" && !filtersActive(params2);

  const items: ItemView[] = shown.map((e) => ({
    key: e.key,
    movie: e.movie,
    show: e.show,
    note: e.note,
    addedBy: e.addedBy ? { name: e.addedBy.name, handle: e.addedBy.handle } : null,
    rank: ranks.get(e.key) ?? 0,
    canRemove: canRemoveItem(access, user?.id ?? null, e.mine ? (user?.id ?? null) : "someone-else"),
    canNote: canEditNote(access, user?.id ?? null, e.mine ? (user?.id ?? null) : "someone-else"),
    year: e.firstReleaseDate?.slice(0, 4) ?? null,
  }));

  // A list keeps a title the viewer marked "Not interested" (with its marker); the card menu must know it.
  const skipped = user ? await searchNotInterested(user.id, shown.filter((e) => !e.show).map((e) => e.tmdbId), shown.filter((e) => e.show).map((e) => e.tmdbId)) : [];
  const mine: Record<number, ClientTitle> = user
    ? {
        ...(await getTitleStates(db, user.id, shown.filter((e) => !e.show).map((e) => e.tmdbId)).catch(() => ({}))),
        ...keyStates(await getTitleStates(db, user.id, shown.filter((e) => e.show).map((e) => e.tmdbId), "tv").catch(() => ({})), "tv"),
      }
    : {};
  const cover = list.coverMovieId ? (entries.find((e) => e.mediaType === list.coverMediaType && e.tmdbId === list.coverMovieId)?.movie.backdropPath ?? null) : null;
  const token = view.shareToken ?? (view.tokenOk ? (kRaw ?? null) : null);
  const watchedCount = entries.filter((e) => watched.has(e.key)).length;
  const size = entries.length;

  const body = (
    <>
      {/* A list of mine (or one I collaborate on, it is under Lists in my Library) belongs to the Library tab. */}
      {(access.role === "owner" || access.role === "collaborator") && <TabOverride tab="library" />}
      <div className="wrap">
        <ListCover posters={entries.slice(0, 4).map((e) => e.movie.posterPath)} backdrop={cover} name={list.name} variant="banner" className="mt-3 rounded-2xl ring-1 ring-white/10 min-[701px]:mt-5" />
        <header className="mb-6 mt-5">
          <h1 className="break-words text-[28px] font-semibold leading-[1.12] tracking-[-0.02em] min-[701px]:text-[34px]">{list.name}</h1>
          {list.description && <p className="mt-2.5 max-w-[68ch] whitespace-pre-wrap break-words text-[16px] leading-[1.55] text-fg-2">{list.description}</p>}
          <div className="mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[14px] text-fg-2">
            <ListPeople owner={view.owner} collaborators={view.collaborators} />
            <VisibilityBadge v={list.visibility} collaborative={list.collaborative} />
            <span>
              <b className="num font-medium text-fg">{size}</b> {unitLabel(size, listUnit(entries))}
              {user && size > 0 && (
                <>
                  {" · "}Watched <b className="num font-medium text-fg">{watchedCount}</b> of <span className="num">{size}</span>
                </>
              )}
            </span>
          </div>
          <div className="mt-5">
            <ListActionsBar
              slug={slug}
              name={list.name}
              description={list.description}
              ranked={list.ranked}
              visibility={list.visibility}
              collaborative={list.collaborative}
              hasCover={list.coverMovieId !== null}
              signedIn={!!user}
              role={access.role === "owner" || access.role === "collaborator" ? access.role : "viewer"}
              canAdd={access.canAdd}
              canEditDetails={access.canEditDetails}
              canJoin={access.canJoin}
              canLeave={access.canLeave}
              canDuplicate={access.canDuplicate}
              canRegenerateLink={access.canRegenerateLink}
              token={token}
              collaborators={access.canManageCollaborators ? view.collaborators : []}
              invited={access.canManageCollaborators ? view.invited : []}
            />
          </div>
        </header>
      </div>

      {size > 0 && (
        <ListToolbar unit={listUnit(entries)} slug={slug} k={view.tokenOk ? (kRaw ?? null) : null} params={params2} genres={genreCounts(entries)} total={filtered.length} size={size} ranked={list.ranked} signedIn={!!user} hideRatings={hide} />
      )}

      <div className="wrap pt-6">
        {size === 0 ? (
          <div className="mx-auto max-w-[460px] px-5 pb-12 pt-6 text-center text-fg-2">
            <Film className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
            <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Nothing here yet</h2>
            <p className="leading-normal">{access.canAdd ? "Use Add titles above, or the “Add to list” button on any movie or show." : "Nothing has been added to this list yet."}</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mx-auto max-w-[460px] px-5 pb-12 pt-6 text-center text-fg-2">
            <h2 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">{listUnit(entries) === "movies" ? "No movies match" : listUnit(entries) === "shows" ? "No shows match" : "No titles match"}</h2>
            <p className="leading-normal">
              Nothing on this list matches those filters.
              {params2.mine && f.services.length === 0 && (
                <>
                  {" "}
                  You haven’t picked your streaming services yet: do it in <Link href="/settings/browsing" className="text-fg underline">Settings</Link>.
                </>
              )}
            </p>
          </div>
        ) : (
          <>
            <ListItems
              slug={slug}
              items={items}
              view={params2.view}
              ranked={list.ranked}
              canReorder={access.canReorder && inOrder}
              isOwner={access.role === "owner"}
              showAddedBy={list.collaborative || view.collaborators.length > 0}
              selectedServices={f.services}
            />
            {filtered.length > shown.length && (
              <div className="mt-8 flex justify-center">
                <Link
                  href={{ pathname: `/l/${slug}`, query: { ...Object.fromEntries(Object.entries(sp).flatMap(([k2, v]) => (k2 === "n" || v === undefined ? [] : [[k2, Array.isArray(v) ? v[0] : v]]))), n: String(Math.min(1000, params2.n + 60)) } }}
                  scroll={false}
                  className="inline-flex h-11 items-center rounded-full border border-line-3 px-6 text-[15px] font-medium text-fg transition-colors hover:border-fg-3"
                >
                  Show more ({filtered.length - shown.length})
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );

  return authEnabled() ? (
    <TitlesProvider initial={mine} signedIn={!!user} hideRatings={hide} notInterested={skipped}>
      {body}
    </TitlesProvider>
  ) : (
    body
  );
}
