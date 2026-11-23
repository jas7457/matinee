import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { External, User } from "@/components/icons";
import { CardSkeleton, GRID, MovieCard } from "@/components/movie-card";
import { Bio } from "@/components/person/bio";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { todayUS } from "@/lib/format";
import { parseFilters } from "@/lib/movie-filters";
import { getMoviesByIds } from "@/lib/movies-query";
import { bioParagraphs, lifeText, roleText } from "@/lib/person";
import { getPerson } from "@/lib/tmdb-person";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";

const IMG = "https://image.tmdb.org/t/p";

const DEPARTMENT: Record<string, string> = { Acting: "Actor", Directing: "Director", Writing: "Writer", Production: "Producer", Camera: "Cinematographer", Sound: "Composer" };

export default function PersonPage({ params }: PageProps<"/person/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Suspense fallback={<PersonSkeleton />}>
          <PersonDetail params={params} />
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

async function PersonDetail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const id = parseId((await params).id);
  if (!id) notFound();
  const person = await getPerson(id);
  if (!person) notFound();

  const { prefs, user } = await getDefaults();
  const f = parseFilters(prefs);
  // "Watch tonight": their movies that are in our list, newest first (the filmography order).
  const credited = person.filmography.map((e) => e.id);
  const tonight = await getMoviesByIds(db, credited, f).catch(() => []);
  const saved = user ? await getTitleStates(db, user.id, tonight.map((m) => m.tmdbId)).catch(() => ({})) : {};

  const today = todayUS();
  const life = lifeText(person.birthday, person.deathday, today);
  const bio = bioParagraphs(person.biography);
  const links = [
    person.imdbId && { href: `https://www.imdb.com/name/${person.imdbId}/`, label: "IMDb" },
    person.instagramId && { href: `https://www.instagram.com/${person.instagramId}/`, label: "Instagram" },
    { href: `https://www.themoviedb.org/person/${person.id}`, label: "TMDB" },
  ].filter((l): l is { href: string; label: string } => !!l);

  const watch = (
    <>
      {tonight.length > 0 && (
        <section className="mt-12" aria-labelledby="watch-tonight">
          <SectionTitle note={`${tonight.length} you can watch now`}>
            <span id="watch-tonight">Watch tonight</span>
          </SectionTitle>
          <div className={GRID}>
            {tonight.map((m, i) => (
              <MovieCard key={m.tmdbId} movie={m} priority={i < 6} note={person.filmography.find((e) => e.id === m.tmdbId)?.year ?? undefined} />
            ))}
          </div>
        </section>
      )}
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

        {person.filmography.length > 0 && (
          <section className="mb-4 mt-12" aria-labelledby="filmography">
            <SectionTitle note={`${person.filmography.length} movies`}>
              <span id="filmography">Filmography</span>
            </SectionTitle>
            <ul className="border-t border-line">
              {person.filmography.map((e) => (
                <li key={e.id} className="border-b border-line">
                  <Link href={`/movie/${e.id}`} className="group/f -mx-2 flex items-center gap-4 rounded-lg px-2 py-2.5 transition-colors hover:bg-white/[0.05]">
                    <span className="grid aspect-[2/3] w-9 shrink-0 place-items-center overflow-hidden rounded-md bg-s2 text-fg-3 min-[701px]:w-10">
                      {e.posterPath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`${IMG}/w92${e.posterPath}`} alt="" loading="lazy" className="size-full object-cover" />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-[15px] font-medium group-hover/f:text-white">{e.title}</b>
                      {roleText(e) && <span className="mt-0.5 block truncate text-[13px] text-fg-3">{roleText(e)}</span>}
                    </span>
                    <span className="num shrink-0 text-[13px] text-fg-3">{e.year ?? "TBA"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {person.filmography.length === 0 && <p className="mt-12 text-fg-3">No movie credits yet.</p>}
      </div>
    </article>
  );
}

function SectionTitle({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
      {children}
      {note && <small className="text-sm font-normal tracking-normal text-fg-3">{note}</small>}
    </h2>
  );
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
