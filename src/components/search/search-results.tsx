"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { loadMoreSearch } from "@/app/search/actions";
import type { SearchCard } from "@/lib/search-cards";
import type { SearchPerson, SearchTv } from "@/lib/search";
import { GRID, MovieCard } from "../movie-card";
import { User } from "../icons";
import { TvCard } from "./tv-card";

const IMG = "https://image.tmdb.org/t/p";

/** Photo grid of people (each opens their page). */
function PeopleGrid({ people }: { people: SearchPerson[] }) {
  return (
    <ul className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-6 3xl:grid-cols-8">
      {people.map((p) => (
        <li key={p.id} className="min-w-0">
          <Link href={`/person/${p.id}`} className="group/p block outline-none">
            <span className="grid aspect-[2/3] place-items-center overflow-hidden rounded-xl bg-s2 text-fg-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)] transition-shadow group-hover/p:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.3)] group-focus-visible/p:ring-2 group-focus-visible/p:ring-accent-hi">
              {p.profilePath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${IMG}/w342${p.profilePath}`} alt="" loading="lazy" className="size-full object-cover [object-position:center_20%]" />
              ) : (
                <User className="size-8" />
              )}
            </span>
            <b className="mt-2 block truncate text-sm font-semibold leading-tight">{p.name}</b>
            <span className="mt-0.5 block truncate text-xs text-fg-3">{p.knownFor.length ? p.knownFor.join(", ") : (p.department ?? "")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Heading({ children, count }: { children: React.ReactNode; count: number }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
      {children}
      <small className="num text-sm font-normal tracking-normal text-fg-3">{count.toLocaleString("en-US")}</small>
    </h2>
  );
}

/** Movies, TV shows (only while the TV side is on) and people, each with its own "Load more" (TMDB pages of ~20). */
export function SearchResults({
  q,
  movies: initialMovies,
  moviesMore,
  totalMovies,
  tv: initialTv = [],
  tvMore = false,
  totalTv = 0,
  tvFirst = false,
  people: initialPeople,
  peopleMore,
  totalPeople,
  peopleFirst = false,
}: {
  q: string;
  movies: SearchCard[];
  moviesMore: boolean;
  totalMovies: number;
  tv?: SearchTv[];
  tvMore?: boolean;
  totalTv?: number;
  /** List the TV shows before the movies (a show's name starts with the query). */
  tvFirst?: boolean;
  people: SearchPerson[];
  peopleMore: boolean;
  totalPeople: number;
  /** List the people before the movies (the query looks like a name). */
  peopleFirst?: boolean;
}) {
  const [movies, setMovies] = useState(initialMovies);
  const [people, setPeople] = useState(initialPeople);
  const [tv, setTv] = useState(initialTv);
  const [tMore, setTMore] = useState(tvMore);
  const [tPage, setTPage] = useState(1);
  const [mMore, setMMore] = useState(moviesMore);
  const [pMore, setPMore] = useState(peopleMore);
  const [mPage, setMPage] = useState(1);
  const [pPage, setPPage] = useState(1);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);

  const more = (type: "movie" | "tv" | "person") =>
    start(async () => {
      setFailed(false);
      try {
        const page = (type === "movie" ? mPage : type === "tv" ? tPage : pPage) + 1;
        const r = await loadMoreSearch(q, type, page);
        if (type === "movie") {
          setMovies((cur) => [...cur, ...r.movies.filter((c) => !cur.some((x) => x.item.tmdbId === c.item.tmdbId))]);
          setMPage(page);
          setMMore(r.hasMore);
        } else if (type === "tv") {
          setTv((cur) => [...cur, ...r.tv.filter((t) => !cur.some((x) => x.id === t.id))]);
          setTPage(page);
          setTMore(r.hasMore);
        } else {
          setPeople((cur) => [...cur, ...r.people.filter((p) => !cur.some((x) => x.id === p.id))]);
          setPPage(page);
          setPMore(r.hasMore);
        }
      } catch {
        setFailed(true);
      }
    });

  const moviesSection = movies.length > 0 && (
        <section key="movies" aria-labelledby="results-movies">
          <Heading count={totalMovies}>
            <span id="results-movies">Movies</span>
          </Heading>
          <div className={GRID}>
            {movies.map((c, i) => (
              <MovieCard key={c.item.tmdbId} movie={c.item} note={c.note} priority={i < 6} />
            ))}
          </div>
          {mMore && (
            <div className="mt-8 flex justify-center">
              <button type="button" disabled={pending} onClick={() => more("movie")} className="btn btn-text">
                {pending ? "Loading…" : "Load more movies"}
              </button>
            </div>
          )}
        </section>
      );

  const tvSection = tv.length > 0 && (
        <section key="tv" aria-labelledby="results-tv">
          <Heading count={totalTv}>
            <span id="results-tv">TV shows</span>
          </Heading>
          <div className={GRID}>
            {tv.map((t, i) => (
              <TvCard key={t.id} show={t} priority={i < 6} />
            ))}
          </div>
          {tMore && (
            <div className="mt-8 flex justify-center">
              <button type="button" disabled={pending} onClick={() => more("tv")} className="btn btn-text">
                {pending ? "Loading…" : "Load more shows"}
              </button>
            </div>
          )}
        </section>
      );

  const peopleSection = people.length > 0 && (
        <section key="people" aria-labelledby="results-people">
          <Heading count={totalPeople}>
            <span id="results-people">People</span>
          </Heading>
          <PeopleGrid people={people} />
          {pMore && (
            <div className="mt-8 flex justify-center">
              <button type="button" disabled={pending} onClick={() => more("person")} className="btn btn-text">
                {pending ? "Loading…" : "Load more people"}
              </button>
            </div>
          )}
        </section>
      );

  const titles = tvFirst ? [tvSection, moviesSection] : [moviesSection, tvSection];
  return (
    <>
      <div className="[&>section]:mt-12 [&>section:first-child]:mt-8">{peopleFirst ? [peopleSection, ...titles] : [...titles, peopleSection]}</div>
      {failed && <p role="alert" className="mt-6 text-center text-sm text-fg-2">Couldn’t load more. Try again in a moment.</p>}
    </>
  );
}
