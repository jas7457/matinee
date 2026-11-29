"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { setHomeSectionsAction } from "@/app/sections-actions";
import { changedKeys, revertKeys, STORED_KEYS, storedFromPrefs, writeSectionsCookie, type SectionData, type SectionItem, type SectionKey, type SectionPrefs, type StoredKey } from "@/lib/home-sections";
import { dropMarked } from "@/lib/not-interested-view";
import { titleKey } from "@/lib/title-key";
import { ChevronLeft, ChevronRight, Close, Settings } from "../icons";
import { CardActions } from "../card-actions";
import { Poster } from "../poster";
import { ScoreIcon } from "../scores";
import { ScrollFade } from "../scroll-fade";
import { ServiceLogo } from "../service-logo";
import { useTitles } from "../titles-provider";
import { TILE_W } from "./skeleton";

/**
 * The "For you" carousel above the browse lists (backlog #2): pill tabs (one per section with something to show) and one sideways row of
 * poster tiles. Placed between the services strip and the filter bar. ✕ hides the section in view for good (signed in: saved on the account;
 * signed out: the `matinee_sections` cookie) with an Undo toast; Settings → Home sections turns them back on.
 */

const hrefOf = (it: SectionItem) => `/${it.media === "tv" ? "tv" : "movie"}/${it.id}`;

const FADE = "[mask-image:linear-gradient(to_right,transparent,#000_var(--fl,0px),#000_calc(100%-var(--fr,24px)),transparent)]";
const ROW = "rail-scroll no-scrollbar flex overflow-x-auto pb-1 [--rail-gap:12px] min-[701px]:[--rail-gap:16px]";

function Score({ it }: { it: SectionItem }) {
  if (!it.score) return null;
  return (
    <span className="inline-flex items-center gap-1">
      <ScoreIcon spec={it.score} className={it.score.key === "imdb" ? "h-[10px] w-[20px]" : "size-[13px]"} />
      <b className="num text-[12px] font-semibold text-fg-2">{it.score.text}</b>
    </span>
  );
}

function Tile({ it, rank }: { it: SectionItem; rank?: number }) {
  return (
    <Link href={hrefOf(it)} data-preview={titleKey(it.media, it.id)} data-media={it.media === "tv" ? "tv" : undefined} className={`press group/tile block outline-none ${TILE_W}`}>
      <span className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-s2 transition-transform duration-300 group-hover/tile:-translate-y-0.5 group-focus-visible/tile:ring-2 group-focus-visible/tile:ring-accent-hi">
        <Poster title={it.title} posterPath={it.posterPath} size="w342" />
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />
        {rank !== undefined && <span className="num pointer-events-none absolute left-1.5 top-1.5 rounded-md border border-line-2 bg-bg/85 px-1.5 py-[3px] text-[11px] font-semibold leading-none">#{rank}</span>}
        {it.score && (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md border border-line-2 bg-bg/90 px-1.5 py-1">
            <Score it={it} />
          </span>
        )}
      </span>
      <span className="mt-2 block truncate text-[13px] font-semibold leading-tight">{it.title}</span>
      <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] leading-tight text-fg-3">
        {it.logo && <ServiceLogo name={it.logo.name} logoPath={it.logo.path} className="size-4 rounded-[5px]" />}
        <span className="truncate">{it.meta}</span>
      </span>
    </Link>
  );
}

/** `undoTo` = the switches before the hide, `undoKeys` = the ones the hide changed (Undo puts back only those). */
type Toast = { text: string; undoTo?: SectionPrefs; undoKeys?: StoredKey[] } | null;

export function Carousel({ sections, signedIn, prefs: initial }: { sections: SectionData[]; signedIn: boolean; prefs: SectionPrefs }) {
  const [prefs, setPrefs] = useState<SectionPrefs>(initial);
  const [active, setActive] = useState<SectionKey>(sections[0]?.key ?? "trending");
  const [toast, setToast] = useState<Toast>(null);
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const row = useRef<HTMLUListElement>(null);

  const shown = sections.filter((s) => prefs[s.key]);
  const cur = shown.find((s) => s.key === active) ?? shown[0];
  // A title marked "Not interested" leaves the row at once (Undo brings it back); rank chips count what is left, so there is no gap.
  const titles = useTitles();
  const items = cur ? dropMarked(cur.items, (it) => !!titles?.isNotInterested(titleKey(it.media, it.id))) : [];

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undoTo ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const scrollBy = useCallback((dir: 1 | -1) => {
    const el = row.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  }, []);

  /** Save the switches: the account (signed in) or the cookie (signed out). False when the account couldn't be written. */
  const persist = useCallback(
    async (next: SectionPrefs): Promise<boolean> => {
      const keys = storedFromPrefs(next);
      if (!signedIn) {
        writeSectionsCookie(keys);
        return true;
      }
      const r = await setHomeSectionsAction({ keys: keys ?? [...STORED_KEYS] }).catch(() => null);
      return !!r?.ok;
    },
    [signedIn],
  );

  const apply = useCallback(
    async (next: SectionPrefs, hidden?: { text: string }) => {
      if (saving) return;
      const before = prefs;
      const changed = changedKeys(before, next);
      setPrefs(next);
      setSaving(true);
      const ok = await persist(next);
      setSaving(false);
      if (!ok) {
        // Only what this save changed goes back.
        setPrefs((p) => revertKeys(p, before, changed));
        setToast({ text: "Couldn’t save that. Please try again." });
        return;
      }
      setToast(hidden ? { text: hidden.text, undoTo: before, undoKeys: changed } : null);
      // The server's answer (and the router's cache of this page) must match, or Back / forward brings a hidden section back.
      router.refresh();
    },
    [prefs, saving, persist, router],
  );

  const hide = () => {
    if (!cur) return;
    const i = shown.indexOf(cur);
    setActive((shown[i + 1] ?? shown[i - 1] ?? cur).key);
    void apply({ ...prefs, [cur.key]: false }, { text: `“${cur.tab}” hidden.` });
  };

  const toastEl = toast && (
    <div role={toast.undoTo ? "status" : "alert"} className="fixed inset-x-0 bottom-6 z-[80] mx-auto flex w-fit max-w-[calc(100%-32px)] items-center gap-4 rounded-full border border-line-3 bg-pop py-3 pl-5 pr-5 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)] max-[700px]:bottom-[calc(70px+env(safe-area-inset-bottom))]">
      <span className="min-w-0">{toast.text}</span>
      {toast.undoTo && (
        <button type="button" disabled={saving} onClick={() => void apply(revertKeys(prefs, toast.undoTo!, toast.undoKeys ?? []))} className="-my-1 -mr-2 shrink-0 rounded-full px-3 py-1 font-semibold text-fg underline-offset-2 transition-colors hover:bg-white/[0.1] disabled:opacity-50">
          Undo
        </button>
      )}
    </div>
  );
  // Everything hidden: the block is gone, the Undo toast stays.
  if (!cur) return toastEl || null;

  const btn = "hit press grid size-8 place-items-center rounded-full transition-colors";
  return (
    <>
      <section aria-label="For you" className="pb-1 pt-1 min-[701px]:pb-2">
        <div className="wrap flex items-center gap-2">
          {shown.length === 1 ? (
            <h2 className="min-w-0 flex-1 truncate text-[16px] font-semibold tracking-[-0.01em]">{cur.tab}</h2>
          ) : (
            <div role="tablist" aria-label="For you" className="pill-row fade-x no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto">
              <ScrollFade />
              {shown.map((s) => {
                const on = s.key === cur.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={(e) => {
                      setActive(s.key);
                      // On a phone the tab can sit past the edge of the pill row: bring it into view (the row only, never the page).
                      e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
                    }}
                    className={`hit press h-9 max-w-[17rem] shrink-0 truncate whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors max-[700px]:h-10 ${on ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
                  >
                    {s.tab}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="flex gap-1.5 max-[700px]:hidden">
              <button type="button" aria-label="Scroll left" onClick={() => scrollBy(-1)} className={`${btn} bg-white/[0.07] text-fg-2 hover:bg-white/[0.12] hover:text-fg`}>
                <ChevronLeft className="size-4" />
              </button>
              <button type="button" aria-label="Scroll right" onClick={() => scrollBy(1)} className={`${btn} bg-white/[0.07] text-fg-2 hover:bg-white/[0.12] hover:text-fg`}>
                <ChevronRight className="size-4" />
              </button>
            </div>
            {signedIn && (
              <Link href="/settings/home" aria-label="Home sections settings" className={`${btn} text-fg-3 hover:bg-white/[0.07] hover:text-fg max-[700px]:hidden`}>
                <Settings className="size-4" />
              </Link>
            )}
            <button type="button" onClick={hide} disabled={saving} aria-label={`Hide ${cur.tab}`} className={`${btn} text-fg-3 hover:bg-white/[0.07] hover:text-fg disabled:opacity-50`}>
              <Close className="size-4" />
            </button>
          </div>
        </div>
        <ul key={cur.key} ref={row} role="tabpanel" className={`${ROW} mt-3.5 ${FADE}`}>
          <li hidden aria-hidden>
            <ScrollFade />
          </li>
          <li aria-hidden className="rail-gutter" />
          {items.map((it, i) => (
            <li key={it.key} data-card className="group/card relative">
              <Tile it={it} rank={it.rank === undefined ? undefined : i + 1} />
              <CardActions tmdbId={it.id} media={it.media} title={it.title} year={it.year} posterPath={it.posterPath} hideNotInterested className="right-1.5 top-1.5 group-hover/card:-translate-y-0.5" />
            </li>
          ))}
          <li aria-hidden className="rail-gutter" />
        </ul>
      </section>
      {toastEl}
    </>
  );
}
