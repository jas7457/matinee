"use client";

import Link from "next/link";
import { useState } from "react";
import { loadMoreSearch, loadMoreUsers } from "@/app/search/actions";
import type { Person, RelState } from "@/lib/friends";
import type { SearchCard } from "@/lib/search-cards";
import type { SearchPerson, SearchTv } from "@/lib/search";
import { canLoadMore, loadMore, needsFetch, startPager, visible, type Pager } from "@/lib/search-pager";
import { GRID, MovieCard } from "../movie-card";
import { useTitles } from "../titles-provider";
import { User } from "../icons";
import { PersonActions } from "../social/person-actions";
import { PersonLink } from "../social/person-row";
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

export type UserHit = Person & { state: RelState };
type Kind = "movie" | "tv" | "person" | "user";

/** Matinee users: avatar, name, @handle (opens the profile) and the friend button the Friends page uses. Names render as React text only. */
function UsersList({ users }: { users: UserHit[] }) {
  return (
    <ul className="grid gap-x-12 border-t border-line min-[900px]:grid-cols-2">
      {users.map((u) => (
        <li key={u.handle} className="flex items-center justify-between gap-3 border-b border-line py-3">
          <PersonLink person={u} />
          <PersonActions handle={u.handle} state={u.state} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Movies, TV shows, people and Matinee users, 10 rows each to start with and each with its own "Load more" (`src/lib/search-pager.ts`:
 * TMDB answers in pages of 20, so a click first reveals rows already fetched and only then asks the server for the next page).
 * The Matinee users section exists only for signed-in viewers (the server sends no users otherwise); it is separate from TMDB people.
 */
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
  users: initialUsers = [],
  usersMore = false,
  totalUsers = 0,
  usersFirst = false,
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
  /** Matinee users (signed-in viewers only). */
  users?: UserHit[];
  usersMore?: boolean;
  totalUsers?: number;
  /** List the users first (the query starts with "@"). */
  usersFirst?: boolean;
}) {
  const ctx = useTitles();
  const [movies, setMovies] = useState<Pager<SearchCard>>(() => startPager(initialMovies, moviesMore));
  const [tv, setTv] = useState<Pager<SearchTv>>(() => startPager(initialTv, tvMore));
  const [people, setPeople] = useState<Pager<SearchPerson>>(() => startPager(initialPeople, peopleMore));
  const [users, setUsers] = useState<Pager<UserHit>>(() => startPager(initialUsers, usersMore));
  const [busy, setBusy] = useState<Kind | null>(null);
  const [failed, setFailed] = useState(false);

  /** One section's "Load more": independent of the others (only its own button says "Loading…"). */
  const more = async <T,>(kind: Kind, pager: Pager<T>, set: (p: Pager<T>) => void, fetchNext: () => Promise<{ items: T[]; hasMore: boolean }>, key: (t: T) => string | number) => {
    setFailed(false);
    if (!needsFetch(pager)) return set(loadMore(pager, null, key));
    setBusy(kind);
    try {
      set(loadMore(pager, await fetchNext(), key));
    } catch {
      setFailed(true);
    } finally {
      setBusy((b) => (b === kind ? null : b));
    }
  };

  const moreMovies = () => more("movie", movies, setMovies, async () => { const r = await loadMoreSearch(q, "movie", movies.page + 1); ctx?.knowNotInterested(r.notInterested ?? []); return { items: r.movies, hasMore: r.hasMore }; }, (c) => c.item.tmdbId);
  const moreTv = () => more("tv", tv, setTv, async () => { const r = await loadMoreSearch(q, "tv", tv.page + 1); ctx?.knowNotInterested(r.notInterested ?? []); return { items: r.tv, hasMore: r.hasMore }; }, (t) => t.id);
  const morePeople = () => more("person", people, setPeople, async () => { const r = await loadMoreSearch(q, "person", people.page + 1); return { items: r.people, hasMore: r.hasMore }; }, (p) => p.id);
  const moreUsers = () => more("user", users, setUsers, async () => { const r = await loadMoreUsers(q, users.items.length); return { items: r.users, hasMore: r.hasMore }; }, (u) => u.handle);

  const loadButton = (kind: Kind, pager: Pager<unknown>, label: string, onClick: () => void) =>
    canLoadMore(pager) && (
      <div className="mt-8 flex justify-center">
        <button type="button" disabled={busy === kind} onClick={onClick} className="btn btn-text">
          {busy === kind ? "Loading…" : label}
        </button>
      </div>
    );

  const moviesSection = movies.items.length > 0 && (
    <section key="movies" aria-labelledby="results-movies">
      <Heading count={totalMovies}>
        <span id="results-movies">Movies</span>
      </Heading>
      <div className={GRID}>
        {visible(movies).map((c, i) => (
          <MovieCard key={c.item.tmdbId} movie={c.item} note={c.note} priority={i < 6} keepNotInterested />
        ))}
      </div>
      {loadButton("movie", movies, "Load more movies", moreMovies)}
    </section>
  );

  const tvSection = tv.items.length > 0 && (
    <section key="tv" aria-labelledby="results-tv">
      <Heading count={totalTv}>
        <span id="results-tv">TV shows</span>
      </Heading>
      <div className={GRID}>
        {visible(tv).map((t, i) => (
          <TvCard key={t.id} show={t} priority={i < 6} />
        ))}
      </div>
      {loadButton("tv", tv, "Load more shows", moreTv)}
    </section>
  );

  const peopleSection = people.items.length > 0 && (
    <section key="people" aria-labelledby="results-people">
      <Heading count={totalPeople}>
        <span id="results-people">People</span>
      </Heading>
      <PeopleGrid people={visible(people)} />
      {loadButton("person", people, "Load more people", morePeople)}
    </section>
  );

  const usersSection = users.items.length > 0 && (
    <section key="users" aria-labelledby="results-users">
      <Heading count={totalUsers}>
        <span id="results-users">Matinee users</span>
      </Heading>
      <UsersList users={visible(users)} />
      {loadButton("user", users, "Load more users", moreUsers)}
    </section>
  );

  const titles = tvFirst ? [tvSection, moviesSection] : [moviesSection, tvSection];
  const ordered = peopleFirst ? [peopleSection, ...titles] : [...titles, peopleSection];
  return (
    <>
      <div className="[&>section]:mt-12 [&>section:first-child]:mt-8">{usersFirst ? [usersSection, ...ordered] : [...ordered, usersSection]}</div>
      {failed && <p role="alert" className="mt-6 text-center text-sm text-fg-2">Couldn’t load more. Try again in a moment.</p>}
    </>
  );
}
