import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { External, User } from "@/components/icons";
import { CardSkeleton, GRID, MovieCard } from "@/components/movie-card";
import { Bio } from "@/components/person/bio";
import { Filmography } from "@/components/person/filmography";
import { KnownFor } from "@/components/person/known-for";
import { ShowMore } from "@/components/person/show-more";
import { ShowCard } from "@/components/show-card";
import { scoreSpecs } from "@/components/scores";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider, type ClientTitle } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { todayUS } from "@/lib/format";
import { applyHideRatings, parseFilters } from "@/lib/movie-filters";
import { getCountry } from "@/lib/country-db";
import type { CountryCode } from "@/lib/countries";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { getMoviesByIds, type MovieItem } from "@/lib/movies-query";
import { bioParagraphs, lifeText, parsePersonMedia, pickKnownFor, rankWeight, roleText, toRows, tracksDepartment } from "@/lib/person";
import { getRowScores, getServiceCatalog, getShowRowInfo, getStreamingShowIds } from "@/lib/person-db";
import { dropHidden, mergeTonight, pickTonight, pickTonightShows, resolveWatchScope, streamingItem, TONIGHT_FIRST, tonightShowIds, type WatchScope } from "@/lib/person-watch";
import { getShowsByIds, type ShowItem } from "@/lib/shows-query";
import { keyStates } from "@/lib/title-key";
import { getPerson, type Person } from "@/lib/tmdb-person";
import { getStreamingDiscover, withOffers } from "@/lib/tmdb-person-watch";
import { getNotInterestedIds } from "@/lib/not-interested";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";

const IMG = "https://image.tmdb.org/t/p";

const DEPARTMENT: Record<string, string> = { Acting: "Actor", Directing: "Director", Writing: "Writer", Production: "Producer", Camera: "Cinematographer", Sound: "Composer" };

export default function PersonPage({ params, searchParams }: PageProps<"/person/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Suspense fallback={<PersonSkeleton />}>
          <PersonDetail params={params} searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

const parseId = (raw: string) => {
  const id = Number(raw);
  return /^\d{1,8}$/.test(raw) && id > 0 ? id : null;
};

export async function generateMetadata({ params }: PageProps<"/person/[id]">): Promise<Metadata> {
  const id = parseId((await params).id);
  const p = id ? await getPerson(id).catch(() => null) : null;
  return { title: p ? `${p.name} · Matinee` : "Matinee" };
}

async function PersonDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const id = parseId((await params).id);
  if (!id) notFound();
  const person = await getPerson(id);
  if (!person) notFound();

  const [{ prefs, user }, hide, country] = await Promise.all([getDefaults(), getHideRatings(), getCountry()]);
  // Spoiler-free users ("Hide ratings"): cards and filmography rows carry no scores.
  const f = applyHideRatings(parseFilters(prefs), hide);
  const sp = await searchParams;
  const all = (Array.isArray(sp.all) ? sp.all[0] : sp.all) === "1";
  const media = parsePersonMedia(sp.type);
  const today = todayUS();

  // The rest of the page's data, in parallel: where they stream (best effort), the rows' scores, the service catalog.
  // Signed in: "Watch tonight" leaves out what I marked Not interested (the filmography and Known for stay as they are). Looked up alongside the rest.
  const hiddenP = user
    ? Promise.all([getNotInterestedIds(db, user.id, "movie"), getNotInterestedIds(db, user.id, "tv")]).then(([m, t]) => ({ movies: m, shows: t })).catch(() => NONE_HIDDEN)
    : Promise.resolve(NONE_HIDDEN);
  const catalog = await getServiceCatalog(db).catch((err) => {
    console.error("service catalog failed:", err instanceof Error ? err.message : err);
    return { providers: [], logos: new Map<string, { name: string; logoPath: string | null }>() };
  });
  const scope = resolveWatchScope(f.services, catalog.providers, all);
  const tvIds = person.filmography.filter((e) => e.media === "tv").map((e) => e.id);
  const [tonight, scores, showInfo] = await Promise.all([
    hiddenP.then((hidden) => loadTonight(person, scope, f, catalog.logos, hidden, country)),
    getRowScores(db, person.filmography.filter((e) => e.media === "movie").map((e) => e.id), f).catch(() => new Map()),
    getShowRowInfo(db, tvIds, f).catch(() => new Map()),
  ]);
  const movieIds = tonight ? tonight.items.flatMap((c) => (c.kind === "movie" ? [c.item.tmdbId] : [])) : [];
  const showKeys = tonight ? tonight.items.flatMap((c) => (c.kind === "show" ? [c.show.tmdbId] : [])) : [];
  const none: Awaited<ReturnType<typeof getTitleStates>> = {};
  const [savedMovies, savedShows] = user && tonight ? await Promise.all([getTitleStates(db, user.id, movieIds).catch(() => none), showKeys.length ? getTitleStates(db, user.id, showKeys, "tv").catch(() => none) : none]) : [none, none];
  const saved: Record<number, ClientTitle> = { ...savedMovies, ...keyStates(savedShows, "tv") };

  const knownFor = pickKnownFor(person.filmography, person.department, today);
  const knownForYears = Object.fromEntries(knownFor.flatMap((e) => (e.media === "tv" && showInfo.get(e.id)?.years ? [[e.id, showInfo.get(e.id)!.years!]] : [])));
  const rows = toRows(person.filmography, scores, undefined, showInfo);

  const life = lifeText(person.birthday, person.deathday, today);
  const bio = bioParagraphs(person.biography);
  const links = [
    person.imdbId && { href: `https://www.imdb.com/name/${person.imdbId}/`, label: "IMDb" },
    person.instagramId && { href: `https://www.instagram.com/${person.instagramId}/`, label: "Instagram" },
    { href: `https://www.themoviedb.org/person/${person.id}`, label: "TMDB" },
  ].filter((l): l is { href: string; label: string } => !!l);

  const watch = (
    <>
      {tonight && (
        <section className="mt-12" aria-labelledby="watch-tonight">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-2">
            <h2 className="flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
              <span id="watch-tonight">Watch tonight</span>
              <small className="text-sm font-normal tracking-normal text-fg-3">{scope.keys.length ? "On your services" : "Streaming now"}</small>
            </h2>
            {scope.canWiden && (
              <Link
                href={personHref(person.id, { all: !all, media })}
                scroll={false}
                replace
                aria-pressed={all}
                className={`ml-auto flex h-8 items-center rounded-full px-3 text-[13px] font-medium transition-colors ${all ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
              >
                All services
              </Link>
            )}
          </div>
          {tonight.items.length ? (
            <ShowMore first={TONIGHT_FIRST} className={GRID}>
              {tonight.items.map((c, i) =>
                c.kind === "show" ? (
                  <ShowCard key={`tv${c.show.tmdbId}`} show={c.show} priority={i < 6} note={c.note} selectedServices={scope.keys} chip={{ label: "TV" }} />
                ) : (
                  <MovieCard key={c.item.tmdbId} movie={c.item} priority={i < 6} note={c.note} selectedServices={scope.keys} hideScores={!c.known || scoreSpecs(c.item).length === 0} />
                ),
              )}
            </ShowMore>
          ) : (
            <p className="border-t border-line pt-4 text-fg-3">Nothing of theirs on your services right now. Try “All services”.</p>
          )}
        </section>
      )}
      <KnownFor entries={knownFor} years={knownForYears} />
    </>
  );

  return (
    <article className="relative isolate overflow-clip">
      {/* A soft wash of the photo, blurred and darkened, as on the movie page. */}
      {person.profilePath && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,transparent_100%)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${IMG}/w185${person.profilePath}`} alt="" className="absolute inset-0 size-full scale-[1.6] object-cover opacity-70 [filter:blur(64px)_saturate(1.4)_brightness(0.5)]" />
        </div>
      )}
      <div className="wrap pt-6 min-[701px]:pt-10">
        <div className="flex gap-5 min-[701px]:gap-9">
          <div className="grid aspect-[2/3] w-[112px] shrink-0 place-items-center self-start overflow-hidden rounded-xl bg-s2 text-fg-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)] min-[701px]:w-[220px] min-[1180px]:w-[260px]">
            {person.profilePath ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${IMG}/h632${person.profilePath}`} alt={person.name} className="size-full object-cover" />
            ) : (
              <User className="size-10" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-balance font-serif text-[clamp(34px,5vw,64px)] font-normal leading-[0.98] tracking-[-0.012em] [text-shadow:0_2px_24px_rgb(0_0_0/0.5)]">{person.name}</h1>
            {person.department && <p className="mt-2 text-[15px] font-medium text-fg-2">{DEPARTMENT[person.department] ?? person.department}</p>}
            <dl className="mt-4 grid max-w-[560px] gap-x-8 gap-y-1 text-[15px] min-[701px]:grid-cols-[auto_1fr]">
              {life && (
                <>
                  <dt className="text-fg-3">{person.deathday ? "Lived" : "Born"}</dt>
                  <dd className="font-medium">{life}</dd>
                </>
              )}
              {person.birthplace && (
                <>
                  <dt className="text-fg-3">Birthplace</dt>
                  <dd className="font-medium">{person.birthplace}</dd>
                </>
              )}
            </dl>
            <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-fg-2">
              {links.map((l) => (
                <li key={l.label}>
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className="group/l inline-flex items-center transition-colors hover:text-fg">
                    {l.label}
                    <External className="ml-0 size-3 max-w-0 text-fg-3 opacity-0 transition-all group-hover/l:ml-1 group-hover/l:max-w-3 group-hover/l:opacity-100" />
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-5 max-[700px]:hidden">
              <Bio paragraphs={bio} />
            </div>
          </div>
        </div>
        <div className="mt-6 min-[701px]:hidden">
          <Bio paragraphs={bio} />
        </div>

        {authEnabled() ? (
          <TitlesProvider initial={saved} signedIn={!!user} hideRatings={hide}>
            {watch}
          </TitlesProvider>
        ) : (
          watch
        )}

        <Filmography rows={rows} department={person.department} initialMedia={media} today={today} />
      </div>
    </article>
  );
}

/** `/person/<id>` with the page-local params that are on: `?all=1` (all services) and `?type=movies|tv`. */
function personHref(id: number, o: { all: boolean; media: string }) {
  const q = new URLSearchParams();
  if (o.all) q.set("all", "1");
  if (o.media !== "all") q.set("type", o.media === "tv" ? "tv" : "movies");
  return q.size ? `/person/${id}?${q}` : `/person/${id}`;
}

/** The signed-in viewer's Not interested ids (empty when signed out). */
type Hidden = { movies: Set<number>; shows: Set<number> };
const NONE_HIDDEN: Hidden = { movies: new Set(), shows: new Set() };

type TonightCard =
  | { kind: "movie"; weight: number; item: MovieItem; note?: string; /** In our database (so it has scores to show). */ known: boolean }
  | { kind: "show"; weight: number; show: ShowItem; note?: string };

/**
 * Their movies and shows you can stream in the US now, filtered to the viewer's services when they have some. Movies (any year, not
 * only ours): TMDB discover. Shows: credits we hold whose availability in OUR database matches (no TMDB request per show; a show we
 * don't hold is skipped). null: hide the section (nothing streams, or both lookups failed; the rest of the page doesn't depend on it).
 * No services match but the person streams elsewhere: an empty list with the "All services" toggle.
 */
async function loadTonight(person: Person, scope: WatchScope, f: ReturnType<typeof parseFilters>, logos: Map<string, { name: string; logoPath: string | null }>, hidden: Hidden, country: CountryCode): Promise<{ items: TonightCard[] } | null> {
  const [movies, shows] = await Promise.all([loadTonightMovies(person, scope, f, logos, hidden.movies, country), loadTonightShows(person, scope, f, hidden.shows, country)]);
  if (!movies && !shows) return null;
  return { items: mergeTonight(movies?.items ?? [], shows?.items ?? []) };
}

async function loadTonightMovies(person: Person, scope: WatchScope, f: ReturnType<typeof parseFilters>, logos: Map<string, { name: string; logoPath: string | null }>, hidden: Set<number>, country: CountryCode): Promise<{ items: TonightCard[] } | null> {
  const strict = tracksDepartment(person.department);
  try {
    const filmography = person.filmography.filter((e) => e.media === "movie");
    // Not interested movies drop out before the picks, so the list is still full.
    const discover = async (providers: string) => dropHidden(await getStreamingDiscover(person.id, providers, country), hidden);
    const hits = pickTonight(await discover(scope.providerIds.join("|")), filmography, { strict });
    if (!hits.length) {
      const widerHasSome = scope.keys.length > 0 && pickTonight(await discover(""), filmography, { strict }).length > 0;
      return widerHasSome ? { items: [] } : null;
    }
    const movies = await withOffers(hits, country);
    const known = new Map((await getMoviesByIds(db, movies.map((m) => m.id), f, { country, includeUnlisted: true }).catch(() => [])).map((m) => [m.tmdbId, m]));
    const credit = new Map(filmography.map((e) => [e.id, e]));
    return {
      items: movies.map((m): TonightCard => {
        const e = credit.get(m.id);
        return { kind: "movie", weight: e ? rankWeight(e) : 0, item: streamingItem(m, known.get(m.id), logos, country), note: (e && roleText(e)) || undefined, known: known.has(m.id) };
      }),
    };
  } catch (err) {
    console.error("watch tonight failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

async function loadTonightShows(person: Person, scope: WatchScope, f: ReturnType<typeof parseFilters>, hidden: Set<number>, country: CountryCode): Promise<{ items: TonightCard[] } | null> {
  try {
    const candidates = tonightShowIds(person.filmography, hidden);
    if (!candidates.length) return null;
    let picked = pickTonightShows(person.filmography, await getStreamingShowIds(db, candidates, country, scope.providerIds));
    if (!picked.length) {
      const widerHasSome = scope.keys.length > 0 && pickTonightShows(person.filmography, await getStreamingShowIds(db, candidates, country)).length > 0;
      return widerHasSome ? { items: [] } : null;
    }
    const held = new Map((await getShowsByIds(db, picked.map((e) => e.id), f, { country, includeUnlisted: true })).map((s) => [s.tmdbId, s]));
    picked = picked.filter((e) => held.has(e.id));
    return { items: picked.map((e): TonightCard => ({ kind: "show", weight: rankWeight(e), show: held.get(e.id)!, note: roleText(e) || undefined })) };
  } catch (err) {
    console.error("watch tonight shows failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

function PersonSkeleton() {
  return (
    <div className="wrap pt-6 min-[701px]:pt-10">
      <div className="flex gap-5 min-[701px]:gap-9">
        <div className="skeleton aspect-[2/3] w-[112px] shrink-0 rounded-xl min-[701px]:w-[220px]" />
        <div className="flex-1 space-y-4 pt-2">
          <div className="skeleton h-12 w-2/3 rounded" />
          <div className="skeleton h-5 w-1/3 rounded" />
          <div className="skeleton h-20 w-full rounded" />
        </div>
      </div>
      <div className={`${GRID} mt-12`}>
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
