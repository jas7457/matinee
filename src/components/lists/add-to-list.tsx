"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { addToListAction, createListWithMovieAction, listPickerAction, removeFromListAction, type PickerList } from "@/app/list-actions";
import { LIST_LIMITS } from "@/lib/list-validation";
import { Check, ListPlus, Plus } from "../icons";
import { fromTitleKey, titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { useTitles } from "../titles-provider";
import { withoutLabParams } from "@/lib/backdrop-lab";
import { FloatingMenu, MENU_ROW } from "./floating-menu";
import { VisibilityIcon } from "./list-ui";

/** `?do=addlist.<key>`: back from sign-in after clicking "Add to list", the picker opens by itself (a TV show's key is negative, see title-key.ts). */
const PENDING = /^addlist\.(-?\d{1,8})$/;

/**
 * The "Add to list" picker for one movie: my lists and the ones I collaborate on, a check on the lists that already hold it (tap to
 * add or remove), and "New list…" inline. Loaded when opened (one server action); every change is validated and authorized on the server.
 */
export function Picker({ tmdbId: key, anchor, align, onClose }: { tmdbId: number; anchor: HTMLElement; align: "left" | "right"; onClose: () => void }) {
  // `key` = movie id, or minus the show's id.
  const { tmdbId, mediaType } = fromTitleKey(key);
  const router = useRouter();
  const [lists, setLists] = useState<PickerList[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    let live = true;
    listPickerAction({ tmdbId, mediaType }).then((r) => {
      if (!live) return;
      if (r.ok) setLists(r.lists);
      else {
        setLists([]);
        setError(r.error);
      }
    });
    return () => {
      live = false;
    };
  }, [tmdbId, mediaType]);

  const toggle = async (l: PickerList) => {
    setBusy(l.slug);
    setError(null);
    const r = l.has ? await removeFromListAction({ slug: l.slug, tmdbId, mediaType }) : await addToListAction({ slug: l.slug, tmdbIds: [tmdbId], mediaType });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setLists((cur) => cur?.map((x) => (x.slug === l.slug ? { ...x, has: !l.has, itemCount: x.itemCount + (l.has ? -1 : 1) } : x)) ?? cur);
    router.refresh();
  };

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy("new");
    setError(null);
    const r = await createListWithMovieAction({ name: n, tmdbId, mediaType });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setName("");
    setCreating(false);
    setLists((cur) => [{ slug: r.slug, name: n, visibility: "private", itemCount: 1, role: "owner", has: true }, ...(cur ?? [])]);
    router.refresh();
  };

  return (
    <FloatingMenu anchor={anchor} align={align} width={280} label="Add to list" onClose={onClose}>
      <p className="px-3 pb-1 pt-2 text-[13px] font-medium text-fg-3 max-[700px]:hidden">Add to list</p>
      {lists === null && <p className="px-3 py-3 text-sm text-fg-3">Loading…</p>}
      {lists?.map((l) => (
        <button key={l.slug} type="button" role="menuitemcheckbox" aria-checked={l.has} disabled={busy === l.slug} onClick={() => toggle(l)} className={`${MENU_ROW} ${l.has ? "text-fg" : ""} disabled:opacity-60`}>
          <span className={`grid size-[19px] shrink-0 place-items-center rounded-md border-[1.5px] ${l.has ? "border-accent bg-accent text-on-accent" : "border-line-3 text-transparent"}`}>
            <Check className="size-3" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{l.name}</span>
            {l.role === "collaborator" && <span className="block text-xs text-fg-3">Shared with you</span>}
          </span>
          <VisibilityIcon v={l.visibility} className="size-3.5 shrink-0" />
        </button>
      ))}
      {lists && lists.length === 0 && !creating && <p className="px-3 py-2 text-sm text-fg-3">You don’t have any lists yet.</p>}
      <div className="my-1 border-t border-line" />
      {creating ? (
        <form
          className="px-2 pb-1.5 pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={LIST_LIMITS.name}
            placeholder="Name of the list"
            aria-label="Name of the new list"
            className="h-11 w-full rounded-[10px] border border-line-2 bg-bg px-3 text-[15px] text-fg placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
          />
          <div className="mt-1 flex items-center gap-1">
            <button type="submit" disabled={!name.trim() || busy === "new"} className="h-11 rounded-[10px] px-3 text-sm font-semibold text-fg disabled:opacity-50 active:bg-white/[0.1]">
              Create and add
            </button>
            <button type="button" onClick={() => setCreating(false)} className="h-11 rounded-[10px] px-3 text-sm text-fg-2 hover:text-fg active:bg-white/[0.1]">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" role="menuitem" onClick={() => setCreating(true)} className={MENU_ROW}>
          <Plus className="size-4" />
          New list…
        </button>
      )}
      <Link role="menuitem" href="/library#lists" onClick={onClose} className={`${MENU_ROW} text-[14px]`}>
        <ListPlus className="size-4" />
        All my lists
      </Link>
      {error && (
        <p role="alert" className="px-3 pb-2 pt-1 text-[13px] leading-snug text-[#ff8a8a]">
          {error}
        </p>
      )}
    </FloatingMenu>
  );
}

/** Opens the picker, or sends a signed-out visitor to sign-in and back (then the picker opens by itself). */
export function useListPicker(tmdbId: number) {
  // `tmdbId` here is already a title key.
  const t = useTitles();
  const router = useRouter();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [button, setButton] = useState<HTMLElement | null>(null);
  const signedIn = !!t?.signedIn;

  useEffect(() => {
    if (!signedIn) return;
    const url = new URL(window.location.href);
    const m = PENDING.exec(url.searchParams.get("do") ?? "");
    if (!m || Number(m[1]) !== tmdbId || !button) return;
    url.searchParams.delete("do");
    window.history.replaceState(null, "", url.pathname + url.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the URL (an external system), once
    setAnchor(button);
  }, [signedIn, tmdbId, button]);

  return {
    available: !!t,
    anchor,
    setEl: setButton,
    toggle: (el: HTMLElement) => {
      if (!signedIn) {
        const url = new URL(window.location.href);
        url.searchParams.set("do", `addlist.${tmdbId}`);
        router.push(`/sign-in?next=${encodeURIComponent(withoutLabParams(url.pathname + url.search))}`);
        return;
      }
      setAnchor((cur) => (cur ? null : el));
    },
    close: () => setAnchor(null),
  };
}

/** Movie page: "Add to list" next to the shelf button. */
export function PageListButton({ tmdbId: id, media = "movie" }: { tmdbId: number; media?: MediaType }) {
  const tmdbId = titleKey(media, id);
  const { available, anchor, setEl, toggle, close } = useListPicker(tmdbId);
  if (!available) return null;
  return (
    <>
      <button
        ref={setEl}
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => toggle(e.currentTarget)}
        className="inline-flex h-11 items-center gap-2 rounded-full border border-line-3 bg-white/[0.08] px-4 text-[15px] font-semibold leading-none text-fg transition-colors hover:bg-white/[0.14]"
      >
        <ListPlus className="size-4" />
        Add to list
      </button>
      {anchor && <Picker tmdbId={tmdbId} anchor={anchor} align="left" onClose={close} />}
    </>
  );
}

/** Poster cards: a second round button under the bookmark, on desktop hover (like the trailer ▶ and the bookmark). Phones use the movie page. */
export function CardListButton({ tmdbId: id, title, group = "card", media = "movie" }: { tmdbId: number; title: string; group?: "card" | "rc"; media?: MediaType }) {
  const tmdbId = titleKey(media, id);
  const { available, anchor, setEl, toggle, close } = useListPicker(tmdbId);
  if (!available) return null;
  const hover = group === "rc" ? "group-hover/rc:opacity-100" : "group-hover/card:opacity-100";
  return (
    <>
      <button
        ref={setEl}
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-label={`Add ${title} to a list`}
        title="Add to list"
        onClick={(e) => toggle(e.currentTarget)}
        className={`absolute right-2 top-[52px] z-10 hidden size-9 place-items-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-white/20 focus-visible:opacity-100 ${hover} [@media(hover:hover)_and_(pointer:fine)]:grid ${anchor ? "opacity-100" : "opacity-0"}`}
      >
        <ListPlus className="size-4" />
      </button>
      {anchor && <Picker tmdbId={tmdbId} anchor={anchor} align="right" onClose={close} />}
    </>
  );
}
