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
import { scoreSpecs } from "@/components/scores";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { todayUS } from "@/lib/format";
import { parseFilters } from "@/lib/movie-filters";
import { getMoviesByIds, type MovieItem } from "@/lib/movies-query";
import { bioParagraphs, defaultRole, lifeText, pickKnownFor, roleCounts, roleText, toRows, tracksDepartment } from "@/lib/person";
import { getRowScores, getServiceCatalog } from "@/lib/person-db";
import { pickTonight, resolveWatchScope, streamingItem, TONIGHT_FIRST, type WatchScope } from "@/lib/person-watch";
import { getPerson, type Person } from "@/lib/tmdb-person";
import { getStreamingDiscover, withOffers } from "@/lib/tmdb-person-watch";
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

  const { prefs, user } = await getDefaults();
  const f = parseFilters(prefs);
  const sp = await searchParams;
  const all = (Array.isArray(sp.all) ? sp.all[0] : sp.all) === "1";
  const today = todayUS();

  // The rest of the page's data, in parallel: where they stream (best effort), the rows' scores, the service catalog.
  const catalog = await getServiceCatalog(db).catch((err) => {
    console.error("service catalog failed:", err instanceof Error ? err.message : err);
    return { providers: [], logos: new Map<string, { name: string; logoPath: string | null }>() };
  });
  const scope = resolveWatchScope(f.services, catalog.providers, all);
  const [tonight, scores] = await Promise.all([
    loadTonight(person, scope, f, catalog.logos),
    getRowScores(db, person.filmography.map((e) => e.id), f).catch(() => new Map()),
  ]);
  const saved = user && tonight ? await getTitleStates(db, user.id, tonight.items.map((c) => c.item.tmdbId)).catch(() => ({})) : {};

  const counts = roleCounts(person.filmography);
  const initialRole = defaultRole(person.department, counts);
  const knownFor = pickKnownFor(person.filmography, person.department, today);
  const rows = toRows(person.filmography, scores);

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
                href={all ? `/person/${person.id}` : `/person/${person.id}?all=1`}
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
              {tonight.items.map((c, i) => (
                <MovieCard key={c.item.tmdbId} movie={c.item} priority={i < 6} note={c.note} selectedServices={scope.keys} hideScores={!c.known || scoreSpecs(c.item).length === 0} />
              ))}
            </ShowMore>
          ) : (
            <p className="border-t border-line pt-4 text-fg-3">Nothing of theirs on your services right now. Try “All services”.</p>
          )}
        </section>
      )}
      <KnownFor entries={knownFor} />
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
          <TitlesProvider initial={saved} signedIn={!!user}>
            {watch}
          </TitlesProvider>
        ) : (
          watch
        )}

        {initialRole && <Filmography rows={rows} counts={counts} initialRole={initialRole} today={today} />}
        {!initialRole && <p className="mt-12 text-fg-3">No movie credits yet.</p>}
      </div>
    </article>
  );
}

type TonightCard = { item: MovieItem; note?: string; /** In our database (so it has scores to show). */ known: boolean };

/**
 * Their movies you can stream in the US now (any year, not only ours): TMDB discover, filtered to the viewer's services when
 * they have some. null: hide the section (nothing streams, or TMDB failed; the rest of the page doesn't depend on it).
 * No services match but the person streams elsewhere: an empty list with the "All services" toggle.
 */
async function loadTonight(person: Person, scope: WatchScope, f: ReturnType<typeof parseFilters>, logos: Map<string, { name: string; logoPath: string | null }>): Promise<{ items: TonightCard[] } | null> {
  const strict = tracksDepartment(person.department);
  try {
    const hits = pickTonight(await getStreamingDiscover(person.id, scope.providerIds.join("|")), person.filmography, { strict });
    if (!hits.length) {
      const widerHasSome = scope.keys.length > 0 && pickTonight(await getStreamingDiscover(person.id, ""), person.filmography, { strict }).length > 0;
      return widerHasSome ? { items: [] } : null;
    }
    const movies = await withOffers(hits);
    const known = new Map((await getMoviesByIds(db, movies.map((m) => m.id), f, { includeUnlisted: true }).catch(() => [])).map((m) => [m.tmdbId, m]));
    const credit = new Map(person.filmography.map((e) => [e.id, e]));
    return {
      items: movies.map((m) => {
        const e = credit.get(m.id);
        return { item: streamingItem(m, known.get(m.id), logos), note: (e && roleText(e)) || undefined, known: known.has(m.id) };
      }),
    };
  } catch (err) {
    console.error("watch tonight failed:", err instanceof Error ? err.message : err);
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
