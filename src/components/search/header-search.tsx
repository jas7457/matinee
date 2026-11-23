"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { SearchMovie, SearchPerson } from "@/lib/search";
import { Close, Search, User } from "../icons";
import { ServiceLogo } from "../service-logo";
import { useTypeahead, type Typeahead } from "./use-typeahead";

const IMG = "https://image.tmdb.org/t/p";

type Row = { id: string; href: string; kind: "movie" | "person" | "all"; movie?: SearchMovie; person?: SearchPerson };

const searchHref = (q: string) => `/search?q=${encodeURIComponent(q)}`;

/** Flat list of what's selectable: movies, then people, then "See all results". */
function rowsOf(t: Typeahead, base: string): Row[] {
  if (!t.data) return [];
  const movies: Row[] = t.data.movies.map((m) => ({ id: `${base}-m${m.id}`, href: `/movie/${m.id}`, kind: "movie" as const, movie: m }));
  const people: Row[] = t.data.people.map((p) => ({ id: `${base}-p${p.id}`, href: `/person/${p.id}`, kind: "person" as const, person: p }));
  const rows: Row[] = t.data.peopleFirst ? [...people, ...movies] : [...movies, ...people];
  if (rows.length) rows.push({ id: `${base}-all`, href: searchHref(t.q), kind: "all" });
  return rows;
}

/**
 * The combobox: text field + listbox of results (ARIA 1.2 pattern: focus stays in the input, the highlighted option is
 * `aria-activedescendant`). ↑/↓ move, Enter opens the highlighted result (or the full results page), Esc closes.
 */
function useCombobox(onDone?: () => void) {
  const router = useRouter();
  const uid = useId();
  const listId = `${uid}-list`;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [act, setAct] = useState<{ key: string; i: number }>({ key: "", i: -1 });
  const t = useTypeahead(text);
  const rows = rowsOf(t, uid);
  const key = `${t.q}|${rows.length}`;
  const active = act.key === key ? act.i : -1;
  const showList = open && t.q !== "";

  const reset = () => {
    setText("");
    setOpen(false);
    onDone?.();
  };
  const go = (href: string) => {
    router.push(href);
    reset();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!rows.length) return;
      e.preventDefault();
      setOpen(true);
      const next = e.key === "ArrowDown" ? (active + 1) % rows.length : (active - 1 + rows.length) % rows.length;
      setAct({ key, i: next });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && rows[active]) go(rows[active].href);
      else if (t.q) go(searchHref(t.q));
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      } else onDone?.();
    }
  };

  const inputProps = {
    role: "combobox" as const,
    "aria-expanded": showList,
    "aria-controls": listId,
    "aria-autocomplete": "list" as const,
    "aria-activedescendant": showList && active >= 0 ? rows[active]?.id : undefined,
    autoComplete: "off",
    autoCorrect: "off",
    spellCheck: false,
    enterKeyHint: "search" as const,
    maxLength: 120,
    value: text,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setText(e.target.value);
      setOpen(true);
    },
    onFocus: () => setOpen(true),
    onKeyDown,
  };
  return { t, rows, active, showList, listId, inputProps, text, setText, setOpen, go, reset, setActive: (i: number) => setAct({ key, i }) };
}

function Thumb({ path, round }: { path: string | null; round?: boolean }) {
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden bg-s3 text-fg-3 ${round ? "size-10 rounded-full" : "h-[54px] w-9 rounded-md"}`}>
      {path ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${IMG}/${round ? "w185" : "w92"}${path}`} alt="" loading="lazy" className={`size-full object-cover ${round ? "[object-position:center_20%]" : ""}`} />
      ) : (
        <User className="size-4" />
      )}
    </span>
  );
}

const optionClass = (selected: boolean) => `flex items-center gap-3 rounded-xl px-2.5 py-1.5 outline-none transition-colors ${selected ? "bg-white/[0.09]" : "hover:bg-white/[0.06]"}`;

/** The dropdown / sheet body. Options are links (middle-click works); focus never leaves the input. */
function Results({ c, large = false }: { c: ReturnType<typeof useCombobox>; large?: boolean }) {
  const { t, rows, active, listId } = c;
  const movies = rows.filter((r) => r.kind === "movie");
  const people = rows.filter((r) => r.kind === "person");
  const all = rows.find((r) => r.kind === "all");
  const empty = t.data && rows.length === 0;
  const status = t.loading ? "Searching…" : t.error ? t.error : empty ? "No results" : t.data ? `${movies.length} movies, ${people.length} people` : "";

  const option = (r: Row, children: React.ReactNode) => (
    <Link
      key={r.id}
      id={r.id}
      role="option"
      aria-selected={rows[active]?.id === r.id}
      href={r.href}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={() => c.setActive(rows.indexOf(r))}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        c.reset();
      }}
      className={optionClass(rows[active]?.id === r.id)}
    >
      {children}
    </Link>
  );

  const movieGroup = movies.length > 0 && (
    <div role="group" aria-labelledby={`${listId}-movies`}>
      <h3 id={`${listId}-movies`} className="px-2.5 pb-1 pt-2 text-xs font-medium text-fg-3">
        Movies
      </h3>
      {movies.map((r) => {
        const m = r.movie!;
        return option(
          r,
          <>
            <Thumb path={m.posterPath} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[15px] font-medium">{m.title}</b>
              <span className="mt-0.5 block truncate text-[13px] text-fg-3">
                {[m.year, m.label].filter(Boolean).join(" · ")}
              </span>
            </span>
            {m.services.length > 0 && (
              <span className="flex shrink-0 items-center gap-1" aria-label={`On ${m.services.map((s) => s.name).join(", ")}`}>
                {m.services.slice(0, 3).map((s) => (
                  <ServiceLogo key={s.key} name={s.name} logoPath={s.logoPath} className="size-5 rounded-[6px]" />
                ))}
              </span>
            )}
          </>,
        );
      })}
    </div>
  );
  const peopleGroup = people.length > 0 && (
    <div role="group" aria-labelledby={`${listId}-people`}>
      <h3 id={`${listId}-people`} className="px-2.5 pb-1 pt-3 text-xs font-medium text-fg-3">
        People
      </h3>
      {people.map((r) => {
        const p = r.person!;
        return option(
          r,
          <>
            <Thumb path={p.profilePath} round />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[15px] font-medium">{p.name}</b>
              <span className="mt-0.5 block truncate text-[13px] text-fg-3">{p.knownFor.length ? p.knownFor.join(", ") : (p.department ?? "")}</span>
            </span>
          </>,
        );
      })}
    </div>
  );

    return (
      <div className={large ? "" : "max-h-[min(70vh,560px)] overflow-y-auto overscroll-contain"}>
        <p className="sr-only" role="status" aria-live="polite">
          {status}
        </p>
        {t.loading && (
          <div aria-hidden className="space-y-2 p-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 px-1 py-1">
                <div className="skeleton h-[60px] w-10 rounded-md" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3.5 w-1/2 rounded" />
                  <div className="skeleton h-3 w-1/4 rounded" />
                </div>
              </div>
            ))}
          </div>
        )}
        {t.error && <p className="px-4 py-5 text-sm text-fg-2">{t.error}</p>}
        {empty && <p className="px-4 py-5 text-sm text-fg-2">Nothing found for “{t.q}”.</p>}
        <div id={listId} role="listbox" aria-label="Search results" hidden={rows.length === 0} className="p-1.5">
          {c.t.data?.peopleFirst ? (
            <>
              {peopleGroup}
              {movieGroup}
            </>
          ) : (
            <>
              {movieGroup}
              {peopleGroup}
            </>
          )}
          {all &&
            option(
              all,
              <>
                <span className="grid size-10 shrink-0 place-items-center">
                  <Search className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium">See all results for “{t.q}”</span>
              </>,
            )}
        </div>
      </div>
  );
}

const field =
  "h-10 w-full rounded-full border border-line-2 bg-white/[0.06] pl-10 pr-4 text-[15px] text-fg placeholder:text-fg-3 outline-none transition-[width,background-color,border-color] hover:bg-white/[0.09] focus:border-line-3 focus:bg-white/[0.1]";

/** Desktop: a compact field that grows when focused, with the results in a popover under it. */
function DesktopSearch() {
  const box = useRef<HTMLDivElement>(null);
  const c = useCombobox();
  const { setOpen } = c;

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [setOpen]);

  return (
    <div ref={box} role="search" className="relative w-[190px] transition-[width] duration-200 focus-within:w-[320px]">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2" />
      <input type="search" aria-label="Search movies and people" placeholder="Search" {...c.inputProps} className={`${field} [&::-webkit-search-cancel-button]:hidden`} />
      {c.showList && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(440px,calc(100vw-32px))] rounded-2xl border border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]">
          <Results c={c} />
        </div>
      )}
    </div>
  );
}

/** Phone: a search icon that opens a full-screen sheet. */
function MobileSearch() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label="Search" aria-haspopup="dialog" onClick={() => setOpen(true)} className="grid size-9 place-items-center rounded-full text-fg-2 transition-colors hover:bg-white/10 hover:text-fg">
        <Search className="size-5 text-current" />
      </button>
      {open && <Sheet onClose={() => setOpen(false)} />}
    </>
  );
}

function Sheet({ onClose }: { onClose: () => void }) {
  const c = useCombobox(onClose);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    input.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <div role="dialog" aria-modal="true" aria-label="Search" className="fixed inset-0 z-[60] flex flex-col bg-bg">
      <div role="search" className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2" />
          <input ref={input} type="search" aria-label="Search movies and people" placeholder="Search movies and people" {...c.inputProps} className={`${field} [&::-webkit-search-cancel-button]:hidden`} />
          {c.text && (
            <button type="button" aria-label="Clear" onMouseDown={(e) => e.preventDefault()} onClick={() => {
                c.setText("");
                input.current?.focus();
              }} className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-fg-3 hover:text-fg">
              <Close className="size-4" />
            </button>
          )}
        </div>
        <button type="button" onClick={onClose} className="btn btn-text shrink-0">
          Cancel
        </button>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain">
        {c.showList ? <Results c={c} large /> : <p className="px-5 py-8 text-center text-sm text-fg-3">Type at least 2 letters to search.</p>}
      </div>
    </div>
  );
}

export function HeaderSearch() {
  return (
    <>
      <div className="max-[700px]:hidden">
        <DesktopSearch />
      </div>
      <div className="min-[701px]:hidden">
        <MobileSearch />
      </div>
    </>
  );
}
