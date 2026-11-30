"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { moveItemAction, removeFromListAction, setNoteAction, updateListAction } from "@/app/list-actions";
import { LIST_LIMITS } from "@/lib/list-validation";
import { fmtRuntime } from "@/lib/format";
import type { MovieItem } from "@/lib/movies-query";
import type { ShowItem } from "@/lib/shows-query";
import { fromTitleKey } from "@/lib/title-key";
import { ArrowDown, ArrowUp, Ellipsis, Film, Grip, Pencil, Trash } from "../icons";
import { GRID, MovieCard, ServiceLogos } from "../movie-card";
import { Poster } from "../poster";
import { ShowCard } from "../show-card";
import { PosterScores, scoresHidden } from "../scores";
import { FloatingMenu, MENU_ROW } from "./floating-menu";

const FINE_POINTER = "(hover: hover) and (pointer: fine)";
const subscribeFine = (cb: () => void) => {
  const m = window.matchMedia(FINE_POINTER);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** A mouse: drag and drop reordering only makes sense there (a touch screen's native drag would fight the long-press menu; it has Move up / down). */
const useFinePointer = () => useSyncExternalStore(subscribeFine, () => window.matchMedia(FINE_POINTER).matches, () => false);

export type ItemView = {
  /** Title key (see title-key.ts): the id, or minus a TV show's id. Unique within the list. */
  key: number;
  movie: MovieItem;
  /** Set for a TV show (`movie` is then its movie-shaped twin for sorting; cards use this). */
  show?: ShowItem;
  note: string | null;
  /** Who added it (shown on collaborative lists). */
  addedBy: { name: string; handle: string | null } | null;
  /** 1-based place in the whole list (shown when ranked). */
  rank: number;
  /** The viewer may remove / annotate it (owner: any; collaborator: their own). */
  canRemove: boolean;
  canNote: boolean;
  /** Release year, for the rows view. */
  year: string | null;
};

type Props = {
  slug: string;
  items: ItemView[];
  view: "grid" | "list";
  ranked: boolean;
  /** Owner, list order with no filters: dragging and the up / down buttons work. */
  canReorder: boolean;
  isOwner: boolean;
  showAddedBy: boolean;
  selectedServices: string[];
};

/** The list's movies as poster cards or rows, with the owner's / collaborators' controls (note, move, cover, remove). */
export function ListItems(p: Props) {
  const router = useRouter();
  // Local copy so removals / moves show at once; a fresh server render brings a fresh array.
  const [state, setState] = useState({ base: p.items, items: p.items });
  let items = state.items;
  if (state.base !== p.items) {
    items = p.items;
    setState({ base: p.items, items });
  }
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string | null>>({});
  const [editing, setEditing] = useState<number | null>(null);

  const fail = (msg: string) => {
    setError(msg);
    setTimeout(() => setError(null), 6000);
  };
  const noteOf = (it: ItemView) => (it.key in notes ? notes[it.key] : it.note);

  const move = async (key: number, toIndex: number) => {
    const from = items.findIndex((i) => i.key === key);
    if (from < 0 || toIndex < 0 || toIndex >= items.length || from === toIndex) return;
    const next = [...items];
    const [it] = next.splice(from, 1);
    next.splice(toIndex, 0, it);
    // Ranks follow the new order.
    const base = Math.min(...items.map((i) => i.rank));
    setState((s) => ({ base: s.base, items: next.map((x, i) => ({ ...x, rank: base + i })) }));
    const r = await moveItemAction({ slug: p.slug, ...fromTitleKey(key), to: toIndex + base - 1 });
    if (!r.ok) {
      setState((s) => ({ base: s.base, items }));
      fail(r.error);
    } else router.refresh();
  };

  const remove = async (key: number) => {
    const prev = items;
    setState((s) => ({ base: s.base, items: s.items.filter((i) => i.key !== key) }));
    const r = await removeFromListAction({ slug: p.slug, ...fromTitleKey(key) });
    if (!r.ok) {
      setState((s) => ({ base: s.base, items: prev }));
      fail(r.error);
    } else router.refresh();
  };

  const setCover = async (key: number) => {
    const { tmdbId, mediaType } = fromTitleKey(key);
    const r = await updateListAction({ slug: p.slug, coverMovieId: tmdbId, coverMediaType: mediaType });
    if (!r.ok) fail(r.error);
    else router.refresh();
  };

  const draggable = p.canReorder && items.length > 1;
  const fine = useFinePointer();
  const dnd = (it: ItemView) =>
    draggable && fine
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            setDragging(it.key);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", String(it.key));
          },
          onDragEnd: () => {
            setDragging(null);
            setOver(null);
          },
          onDragOver: (e: React.DragEvent) => {
            if (dragging === null) return;
            e.preventDefault();
            setOver(it.key);
          },
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            const to = items.findIndex((i) => i.movie.tmdbId === it.key);
            if (dragging !== null) void move(dragging, to);
            setDragging(null);
            setOver(null);
          },
        }
      : {};

  const controls = (it: ItemView, i: number) => (
    <ItemMenu
      title={it.movie.title}
      hasNote={!!noteOf(it)}
      canNote={it.canNote}
      canRemove={it.canRemove}
      canMove={draggable}
      canCover={p.isOwner}
      first={i === 0}
      last={i === items.length - 1}
      onNote={() => setEditing(it.key)}
      onUp={() => move(it.key, i - 1)}
      onDown={() => move(it.key, i + 1)}
      onCover={() => setCover(it.key)}
      onRemove={() => remove(it.key)}
    />
  );

  const footer = (it: ItemView, i: number) => {
    const note = noteOf(it);
    const hasControls = it.canNote || it.canRemove || draggable || p.isOwner;
    const by = p.showAddedBy && it.addedBy ? it.addedBy : null;
    if (editing === it.key) {
      return (
        <NoteEditor
          initial={note ?? ""}
          onCancel={() => setEditing(null)}
          onSave={async (text) => {
            const r = await setNoteAction({ slug: p.slug, ...fromTitleKey(it.key), note: text });
            if (!r.ok) return r.error;
            setNotes((n) => ({ ...n, [it.key]: r.note }));
            setEditing(null);
            router.refresh();
            return null;
          }}
        />
      );
    }
    if (!note && !by && !hasControls) return null;
    return (
      <div className="mt-2 flex items-start gap-2 px-0.5">
        <div className="min-w-0 flex-1">
          {note && <p className="line-clamp-5 whitespace-pre-wrap break-words text-[13px] leading-snug text-fg-2">{note}</p>}
          {by && (
            <p className={`${note ? "mt-1" : ""} truncate text-xs text-fg-3`}>
              Added by{" "}
              {by.handle ? (
                <Link href={`/u/${by.handle}`} className="hover:text-fg hover:underline">
                  {by.name}
                </Link>
              ) : (
                by.name
              )}
            </p>
          )}
        </div>
        {hasControls && <div className="-mr-1.5 -mt-1 shrink-0">{controls(it, i)}</div>}
      </div>
    );
  };

  return (
    <>
      {error && (
        <div role="alert" className="fixed inset-x-0 bottom-6 z-[80] max-[700px]:bottom-[calc(var(--tabbar-h)+12px)] mx-auto w-fit max-w-[calc(100%-32px)] rounded-full border border-line-3 bg-pop px-5 py-3 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)]">
          {error}
        </div>
      )}
      {p.view === "list" ? (
        <ul className="divide-y divide-line border-y border-line">
          {items.map((it, i) => (
            <li key={it.key} {...dnd(it)} className={`flex gap-3.5 py-4 min-[701px]:gap-5 ${over === it.key && dragging !== it.key ? "bg-white/[0.05]" : ""} ${dragging === it.key ? "opacity-40" : ""}`}>
              {p.ranked && <span className="num w-7 shrink-0 pt-1 text-right text-[22px] font-semibold leading-none text-fg-3 min-[701px]:w-9 min-[701px]:text-[26px]">{it.rank}</span>}
              <Link href={it.show ? `/tv/${it.movie.tmdbId}` : `/movie/${it.movie.tmdbId}`} className="relative aspect-[2/3] w-[64px] shrink-0 self-start overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10 min-[701px]:w-[84px]">
                <Poster title={it.movie.title} posterPath={it.movie.posterPath} size="w185" />
              </Link>
              <div className="min-w-0 flex-1">
                <h3 className="text-[16px] font-semibold leading-tight tracking-[-0.005em]">
                  <Link href={it.show ? `/tv/${it.movie.tmdbId}` : `/movie/${it.movie.tmdbId}`} className="hover:underline">
                    {it.movie.title}
                  </Link>
                </h3>
                <p className="mt-1 truncate text-[13px] text-fg-3">{[it.show ? "TV" : null, it.year, it.show ? it.show.sub.split(" · ")[0] : fmtRuntime(it.movie.runtime), it.movie.genres.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</p>
                <div className="@container/card mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2">
                  {!scoresHidden(it.movie) && (
                    <div className="flex items-center gap-4">
                      <PosterScores movie={it.movie} />
                    </div>
                  )}
                  <ServiceLogos movie={it.movie} selected={p.selectedServices} className="relative" />
                </div>
                {footer(it, i)}
              </div>
              {draggable && <Grip className="hidden size-5 shrink-0 cursor-grab self-center text-fg-3 min-[701px]:block" />}
            </li>
          ))}
        </ul>
      ) : (
        <div className={GRID}>
          {items.map((it, i) => (
            <div key={it.key} {...dnd(it)} className={`min-w-0 rounded-xl ${over === it.key && dragging !== it.key ? "ring-2 ring-accent-hi ring-offset-4 ring-offset-bg" : ""} ${dragging === it.key ? "opacity-40" : ""}`}>
              {it.show ? (
                <ShowCard show={it.show} priority={i < 6} chip={{ label: p.ranked ? `#${it.rank} · TV` : "TV" }} />
              ) : (
                <MovieCard movie={it.movie} priority={i < 6} chip={p.ranked ? { label: `#${it.rank}` } : undefined} />
              )}
              {footer(it, i)}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function NoteEditor({ initial, onSave, onCancel }: { initial: string; onSave: (text: string) => Promise<string | null>; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const m = await onSave(text);
        setBusy(false);
        if (m) setErr(m);
      }}
    >
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={LIST_LIMITS.note}
        rows={3}
        aria-label="Note"
        placeholder="A note about this movie (plain text)"
        className="w-full resize-y rounded-[10px] border border-line-2 bg-bg px-3 py-2 text-[14px] leading-snug text-fg placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
      />
      {err && (
        <p role="alert" className="mt-1 text-[13px] text-[#ff8a8a]">
          {err}
        </p>
      )}
      <div className="mt-1.5 flex items-center gap-3">
        <button type="submit" disabled={busy} className="text-sm font-semibold text-fg disabled:opacity-50">
          Save
        </button>
        <button type="button" onClick={onCancel} className="text-sm text-fg-2 hover:text-fg">
          Cancel
        </button>
        <span className="num ml-auto text-xs text-fg-3">
          {text.length}/{LIST_LIMITS.note}
        </span>
      </div>
    </form>
  );
}

function ItemMenu(p: {
  title: string;
  hasNote: boolean;
  canNote: boolean;
  canRemove: boolean;
  canMove: boolean;
  canCover: boolean;
  first: boolean;
  last: boolean;
  onNote: () => void;
  onUp: () => void;
  onDown: () => void;
  onCover: () => void;
  onRemove: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);
  const run = (f: () => void) => () => {
    close();
    f();
  };
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-label={`Options for ${p.title}`}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        className="hit grid size-8 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/10 hover:text-fg active:bg-white/10"
      >
        <Ellipsis className="size-[18px]" />
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} align="right" width={230} label={`Options for ${p.title}`} title={p.title} onClose={close}>
          {p.canNote && (
            <button type="button" role="menuitem" onClick={run(p.onNote)} className={MENU_ROW}>
              <Pencil className="size-4 text-fg-3" />
              {p.hasNote ? "Edit note" : "Add a note"}
            </button>
          )}
          {p.canMove && !p.first && (
            <button type="button" role="menuitem" onClick={run(p.onUp)} className={MENU_ROW}>
              <ArrowUp className="size-4 text-fg-3" />
              Move up
            </button>
          )}
          {p.canMove && !p.last && (
            <button type="button" role="menuitem" onClick={run(p.onDown)} className={MENU_ROW}>
              <ArrowDown className="size-4 text-fg-3" />
              Move down
            </button>
          )}
          {p.canCover && (
            <button type="button" role="menuitem" onClick={run(p.onCover)} className={MENU_ROW}>
              <Film className="size-4 text-fg-3" />
              Use as cover
            </button>
          )}
          {p.canRemove && (
            <button type="button" role="menuitem" onClick={run(p.onRemove)} className={`${MENU_ROW} hover:text-[#ff8a8a]`}>
              <Trash className="size-4 text-fg-3" />
              Remove from list
            </button>
          )}
        </FloatingMenu>
      )}
    </>
  );
}
