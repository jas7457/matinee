"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LIBRARY_MEDIA, type LibraryMedia } from "@/lib/library";
import { defaultRole, rowRoleCounts, selectRows, type FilmRow, type FilmSort, type Role } from "@/lib/person";
import { Segmented } from "../filters/popover-parts";
import { ScrollFade } from "../scroll-fade";
import { ImdbIcon, TomatoIcon } from "../score-icons";

const IMG = "https://image.tmdb.org/t/p";
const FIRST = 20;

const ROLE_LABEL: Record<Role, string> = { Acting: "Acting", Directing: "Directing", Writing: "Writing", Producing: "Producing" };
const SORTS: { value: FilmSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "popular", label: "Most popular" },
];

/**
 * The filmography: an All · Movies · TV switch (when they have both; `?type=movies|tv`), role chips (with counts), sort, the first 20
 * rows and "Show all N" (instant, in the browser). The server renders the default view, so the page ships 20 rows plus compact JSON
 * for the rest instead of every row's markup. Appearances ("Self", archive footage, making-ofs, talk-show guest spots) are hidden
 * behind a toggle, in Acting only.
 */
export function Filmography({ rows, department, initialMedia, today }: { rows: FilmRow[]; department: string | null; initialMedia: LibraryMedia; today: string }) {
  const hasTv = rows.some((r) => r.tv);
  const hasMovies = rows.some((r) => !r.tv);
  const both = hasTv && hasMovies;
  const [picked, setMedia] = useState<LibraryMedia>(initialMedia);
  const media: LibraryMedia = both ? picked : hasTv ? "tv" : "movie";
  const [pickedRole, setRole] = useState<Role | null>(null);
  const [sort, setSort] = useState<FilmSort>("newest");
  const [appearances, setAppearances] = useState(false);
  const [all, setAll] = useState(false);

  const counts = useMemo(() => rowRoleCounts(rows, media), [rows, media]);
  // The chosen role stays while the media filter has credits in it; otherwise the person's usual one.
  const role: Role | null = pickedRole && counts.some((c) => c.role === pickedRole) ? pickedRole : defaultRole(department, counts);
  const view = useMemo(() => (role ? selectRows(rows, { role, sort, appearances, today, media }) : { upcoming: [], released: [], appearances: 0 }), [rows, role, sort, appearances, today, media]);
  const list = [...view.upcoming, ...view.released];
  const shown = all ? list : list.slice(0, FIRST);
  const upcomingShown = Math.min(view.upcoming.length, shown.length);
  const noun = media === "tv" ? (list.length === 1 ? "show" : "shows") : media === "movie" ? (list.length === 1 ? "movie" : "movies") : list.length === 1 ? "title" : "titles";

  const pick = (r: Role) => {
    setRole(r);
    setAll(false);
  };
  const pickMedia = (m: LibraryMedia) => {
    setMedia(m);
    setAll(false);
    const url = new URL(window.location.href);
    if (m === "all") url.searchParams.delete("type");
    else url.searchParams.set("type", m === "tv" ? "tv" : "movies");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  };

  if (!role) return <p className="mt-12 text-fg-3">No credits yet.</p>;

  return (
    <section className="mb-4 mt-12" aria-labelledby="filmography">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h2 className="flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
          <span id="filmography">Filmography</span>
          <small className="num whitespace-nowrap text-sm font-normal tracking-normal text-fg-3">{list.length} {noun}</small>
        </h2>
        {both && (
          <div role="radiogroup" aria-label="Movies or TV" className="flex gap-1.5">
            {LIBRARY_MEDIA.map((m) => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={m.key === media}
                onClick={() => pickMedia(m.key)}
                className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${m.key === media ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div role="radiogroup" aria-label="Role" className="pill-row fade-x no-scrollbar -mx-1 flex min-w-0 max-w-full gap-1.5 overflow-x-auto px-1 min-[701px]:gap-2">
          <ScrollFade />
          {counts.map((c) => (
            <button
              key={c.role}
              type="button"
              role="radio"
              aria-checked={c.role === role}
              onClick={() => pick(c.role)}
              className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors duration-150 min-[701px]:px-3.5 ${c.role === role ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
            >
              {ROLE_LABEL[c.role]}
              <span className={`num text-[13px] ${c.role === role ? "text-bg/60" : "text-fg-3"}`}>{c.count}</span>
            </button>
          ))}
        </div>
        <div className="w-[210px] max-[420px]:w-full">
          <Segmented label="Sort" options={SORTS} value={sort} onChange={setSort} />
        </div>
      </div>

      {list.length === 0 ? (
        <p className="border-t border-line py-6 text-fg-3">No {ROLE_LABEL[role].toLowerCase()} credits{appearances ? "" : " to list"}.</p>
      ) : (
        <ul className="border-t border-line">
          {shown.map((r, i) => (
            <li key={`${r.tv ? "t" : "m"}${r.id}`} className="border-b border-line">
              {view.upcoming.length > 0 && (i === 0 || i === upcomingShown) && (
                <p className="pb-1 pt-4 text-[13px] font-medium text-fg-3">{i === 0 && upcomingShown > 0 ? "Upcoming" : "Released"}</p>
              )}
              <Row r={r} />
            </li>
          ))}
        </ul>
      )}

      {(list.length > FIRST || (role === "Acting" && view.appearances > 0)) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5">
          {list.length > FIRST && (
            <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className="btn btn-text -ml-1">
              {all ? "Show fewer" : `Show all ${list.length}`}
            </button>
          )}
          {role === "Acting" && view.appearances > 0 && (
            <button type="button" aria-pressed={appearances} onClick={() => setAppearances((a) => !a)} className="btn btn-text">
              {appearances ? "Hide appearances" : `Show appearances (${view.appearances})`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Row({ r }: { r: FilmRow }) {
  const year = r.tv && r.years ? r.years : r.date ? r.date.slice(0, 4) : "TBA";
  return (
    <Link href={`/${r.tv ? "tv" : "movie"}/${r.id}`} prefetch={false} className="group/f -mx-2 flex items-center gap-4 rounded-lg px-2 py-2.5 transition-colors hover:bg-white/[0.05]">
      <span className="grid aspect-[2/3] w-9 shrink-0 place-items-center overflow-hidden rounded-md bg-s2 text-fg-3 min-[701px]:w-10">
        {r.poster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${IMG}/w92${r.poster}`} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <b className="flex items-center gap-2 text-[15px] font-medium group-hover/f:text-white">
          <span className="truncate">{r.title}</span>
          {r.tv && <span className="shrink-0 rounded-md border border-line-2 px-1.5 py-[3px] text-[10px] font-semibold uppercase leading-none tracking-wide text-fg-2">TV</span>}
        </b>
        {r.line && <span className="mt-0.5 block truncate text-[13px] text-fg-3">{r.line}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="num whitespace-nowrap text-[13px] text-fg-3">{year}</span>
        {(r.rt !== undefined || r.imdb !== undefined) && (
          <span className="flex items-center gap-2.5 text-[12px] font-semibold leading-none">
            {r.rt !== undefined && (
              <span className="num flex items-center gap-1" title={`Tomatometer ${r.rt}%`}>
                <TomatoIcon fresh={r.rt >= 60} className="size-3.5" />
                {r.rt}%
              </span>
            )}
            {r.imdb !== undefined && (
              <span className="num flex items-center gap-1" title={`IMDb ${r.imdb.toFixed(1)}`}>
                <ImdbIcon className="h-[10px] w-5" />
                {r.imdb.toFixed(1)}
              </span>
            )}
          </span>
        )}
      </span>
    </Link>
  );
}
