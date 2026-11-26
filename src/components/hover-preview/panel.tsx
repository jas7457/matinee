"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fmtCompact, fmtCount, fmtRuntime } from "@/lib/format";
import { offerLabel, mergeOffers } from "@/lib/offers";
import { friendsLine, type PreviewMe, type PreviewPublic } from "@/lib/preview";
import { placePreview, PREVIEW_WIDTH } from "@/lib/preview-position";
import { SHELF_LABEL } from "@/lib/shelves";
import { ListPlus, StarFilled } from "../icons";
import { Picker, useListPicker } from "../lists/add-to-list";
import { ScoreIcon, scoreCountLabel, scoreSpecs } from "../scores";
import { ServiceLogo } from "../service-logo";
import { Menu as ShelfMenu, ShelfIcon } from "../shelf-menu";
import { useTitles } from "../titles-provider";
import { TrailerButton } from "../trailer-modal";
import { loadMe, loadPublic, peekMe, peekPublic } from "./data";

const IMG = "https://image.tmdb.org/t/p";
const MAX_ROWS = 5;
const NONE: string[] = [];
/** A tagline only shows when it is short enough to sit comfortably above the overview. */
const TAGLINE_MAX = 64;

export type PanelProps = {
  id: number;
  card: HTMLElement;
  /** The card's own title (shown while loading). */
  cardTitle: string;
  tone: string | null;
  via: "pointer" | "keyboard";
  onEnter: () => void;
  onLeave: () => void;
  onPin: (pinned: boolean) => void;
  /** Close and give focus back to the card (Esc / Tab out of the panel). */
  onExit: () => void;
};

function usePreviewData(id: number) {
  const [data, setData] = useState<{ id: number; pub: PreviewPublic | null | undefined; me: PreviewMe | null | undefined }>(() => ({ id, pub: peekPublic(id), me: peekMe(id) }));
  useEffect(() => {
    let live = true;
    void loadPublic(id).promise.then((pub) => live && setData((d) => (d.id === id ? { ...d, pub } : { id, pub, me: peekMe(id) })));
    void loadMe(id).promise.then((me) => live && setData((d) => (d.id === id ? { ...d, me } : { id, pub: peekPublic(id), me })));
    return () => {
      live = false;
    };
  }, [id]);
  return data;
}

const score = (r: { value: number | null; count: number | null }, min: number) => ({ value: r.value, count: r.count, faded: r.value !== null && (r.count ?? 0) < min });

function Label({ children }: { children: React.ReactNode }) {
  return <p className="mb-1.5 text-xs font-medium text-fg-3">{children}</p>;
}

function Scores({ pub, me }: { pub: PreviewPublic; me: PreviewMe | null | undefined }) {
  const s = pub.scores;
  const t = me?.thresholds ?? { minCritics: 20, minAudience: 500, minVotes: 1000 };
  const specs = useMemo(() => (s ? scoreSpecs({ tomatometer: score(s.tomatometer, t.minCritics), popcornmeter: score(s.popcornmeter, t.minAudience), imdb: score(s.imdb, t.minVotes) }) : []), [s, t.minCritics, t.minAudience, t.minVotes]);
  if (!s) return null;
  const extra: { name: string; text: string; count: string | null }[] = [];
  if (s.metacritic.value !== null) extra.push({ name: "Metacritic", text: String(s.metacritic.value), count: s.metacritic.count ? fmtCount(s.metacritic.count, "critic") : null });
  if (s.letterboxd.value !== null) extra.push({ name: "Letterboxd", text: `${s.letterboxd.value.toFixed(1)}/5`, count: s.letterboxd.count ? `${fmtCompact(s.letterboxd.count)} ratings` : null });
  if (!specs.length && !extra.length) return null;
  return (
    <section aria-label="Scores" className="border-t border-line pt-3">
      {specs.length > 0 && (
        <ul className="grid grid-cols-3 gap-x-2">
          {specs.map((sp) => (
            <li key={sp.key} aria-label={`${sp.name} ${sp.text}`} title={`${sp.name} · ${sp.source}`} className={`flex min-w-0 items-start gap-1.5 ${sp.faded ? "opacity-60" : ""}`}>
              <span className="mt-px">
                <ScoreIcon spec={sp} className={sp.key === "imdb" ? "h-[13px] w-[26px]" : "size-4"} />
              </span>
              <span className="flex min-w-0 flex-col gap-1">
                <b className="num text-[15px] font-semibold leading-none tracking-[-0.01em]">{sp.text}</b>
                {scoreCountLabel(sp) && <span className="truncate text-[11px] leading-none text-fg-3">{scoreCountLabel(sp)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {extra.length > 0 && (
        <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-fg-3 ${specs.length ? "mt-2.5" : ""}`}>
          {extra.map((e) => (
            <li key={e.name} title={e.count ?? undefined}>
              {e.name} <b className="num font-semibold text-fg">{e.text}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Where the preview's title leads: the movie page, or the show page. */
const pageOf = (pub: { id: number; media?: "movie" | "tv" }) => `/${pub.media === "tv" ? "tv" : "movie"}/${pub.id}`;

function Where({ pub, me }: { pub: PreviewPublic; me: PreviewMe | null | undefined }) {
  const mine = me?.services ?? NONE;
  const offers = useMemo(() => mergeOffers(pub.where, mine), [pub.where, mine]);
  if (!pub.known && !pub.arrival) return null; // a movie we hold nothing about: nothing to say about where it plays
  const shown = offers.slice(0, MAX_ROWS);
  const more = offers.length - shown.length;
  return (
    <section aria-label="Where to watch" className="border-t border-line pt-3">
      <Label>{pub.status === "coming" ? "Coming soon" : "Where to watch"}</Label>
      {pub.status === "coming" && pub.arrival ? (
        <p className="text-[13.5px] font-medium">{pub.arrival}</p>
      ) : shown.length ? (
        <ul>
          {shown.map((o) => (
            <li key={o.key}>
              <a href={o.url} target="_blank" rel="noopener noreferrer" className="-mx-1.5 flex h-8 items-center gap-2 rounded-lg px-1.5 text-[13.5px] transition-colors hover:bg-white/[0.06]" title={o.direct ? `Open on ${o.name}` : `Where to watch on TMDB`}>
                <ServiceLogo name={o.name} logoPath={o.logoPath} className="size-[20px] rounded-[5px]" />
                <span className="min-w-0 truncate">{o.name}</span>
                {mine.includes(o.key) && <span className="shrink-0 rounded-full bg-white/[0.09] px-1.5 py-[2px] text-[10.5px] font-medium leading-none text-fg-2">Your service</span>}
                <span className="ml-auto shrink-0 text-xs text-fg-3">{offerLabel(o.kinds)}</span>
              </a>
            </li>
          ))}
          {more > 0 && (
            <li>
              <Link href={pageOf(pub)} className="-mx-1.5 flex h-7 items-center rounded-lg px-1.5 text-xs text-fg-3 hover:text-fg">
                +{more} more
              </Link>
            </li>
          )}
        </ul>
      ) : (
        <p className="text-[13.5px] text-fg-2">{pub.status === "theaters" ? "In theaters now. Not at home yet." : "Not streaming in the US"}</p>
      )}
    </section>
  );
}

function You({ id, me }: { id: number; me: PreviewMe | null | undefined }) {
  const titles = useTitles();
  const cur = titles?.signedIn ? titles.get(id) : undefined;
  const friends = friendsLine(me?.friends ?? null);
  if (!cur && !friends) return null;
  const shelf = cur ? (cur.status === "want_to_watch" ? "On your Want to watch" : cur.status === "watching" ? "You’re watching this" : cur.status === "stopped" ? "You stopped watching this" : "You watched this") : null;
  return (
    <section aria-label="You and your friends" className="space-y-1 border-t border-line pt-3 text-[13px] text-fg-2">
      {cur && (
        <p className="flex flex-wrap items-center gap-x-1.5">
          <ShelfIcon status={cur.status} className="size-3.5 shrink-0" />
          <span>{shelf}</span>
          {cur.rating !== null && (
            <span className="flex items-center gap-1 text-fg">
              · You rated <StarFilled className="size-3 text-fg" /> <b className="num font-semibold">{cur.rating / 4}</b>
            </span>
          )}
        </p>
      )}
      {friends && <p className="truncate">{friends}</p>}
    </section>
  );
}

const PILL = "inline-flex h-9 items-center gap-1.5 rounded-full border border-line-3 bg-white/[0.06] px-3.5 text-[13.5px] font-semibold leading-none text-fg transition-colors hover:bg-white/[0.12]";

function Actions({ id, title, trailerKey, onPin }: { id: number; title: string; trailerKey: string | null; onPin: (p: boolean) => void }) {
  const titles = useTitles();
  const [shelfAnchor, setShelfAnchor] = useState<HTMLElement | null>(null);
  const { available, anchor: listAnchor, setEl, toggle, close: closeList } = useListPicker(id);
  const pinned = useRef(false);
  const notify = useRef(onPin);
  useEffect(() => {
    notify.current = onPin;
  });
  const open = !!shelfAnchor || !!listAnchor;
  useEffect(() => {
    if (open !== pinned.current) {
      pinned.current = open;
      notify.current(open);
    }
  }, [open]);
  // The panel went away with a menu open: let go of the pin.
  useEffect(
    () => () => {
      if (pinned.current) notify.current(false);
    },
    [],
  );
  const cur = titles?.get(id);
  return (
    <div className="flex items-center gap-2 border-t border-line pt-3">
      {trailerKey && (
        <TrailerButton videoKey={trailerKey} title={title} onOpenChange={onPin} className="btn btn-primary h-9 px-3.5 text-[13.5px]">
          <svg aria-hidden viewBox="0 0 24 24" className="size-3.5 fill-current">
            <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z" />
          </svg>
          Trailer
        </TrailerButton>
      )}
      {titles && (
        <button
          type="button"
          aria-haspopup={cur ? "menu" : undefined}
          aria-expanded={cur ? !!shelfAnchor : undefined}
          onClick={(e) => {
            if (!cur) titles.setStatus(id, "want_to_watch");
            else setShelfAnchor(shelfAnchor ? null : e.currentTarget);
          }}
          className={PILL}
        >
          <ShelfIcon status={cur?.status} className="size-4 text-fg-2" />
          {cur ? SHELF_LABEL[cur.status] : "Want to watch"}
        </button>
      )}
      {available && (
        <button
          ref={setEl}
          type="button"
          aria-haspopup="menu"
          aria-expanded={!!listAnchor}
          aria-label="Add to list"
          title="Add to list"
          onClick={(e) => toggle(e.currentTarget)}
          className="btn btn-circle ml-auto size-9 border border-line-3 bg-white/[0.06] hover:bg-white/[0.12]"
        >
          <ListPlus className="size-4 text-fg-2" />
        </button>
      )}
      {shelfAnchor && <ShelfMenu id={id} anchor={shelfAnchor} align="left" onClose={() => setShelfAnchor(null)} />}
      {listAnchor && <Picker tmdbId={id} anchor={listAnchor} align="right" onClose={closeList} />}
    </div>
  );
}

function Skeleton() {
  return (
    <div aria-hidden className="space-y-3 px-4 pb-4 pt-3.5">
      <div className="skeleton h-3 w-2/3 rounded" />
      <div className="space-y-2">
        <div className="skeleton h-3 w-full rounded" />
        <div className="skeleton h-3 w-full rounded" />
        <div className="skeleton h-3 w-4/5 rounded" />
      </div>
      <div className="skeleton h-10 w-full rounded-lg" />
      <div className="skeleton h-16 w-full rounded-lg" />
    </div>
  );
}

export function PreviewPanel({ id, card, cardTitle, tone, via, onEnter, onLeave, onPin, onExit }: PanelProps) {
  const { pub, me } = usePreviewData(id);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; side: "right" | "left" } | null>(null);

  // Place it beside the card; re-place when its content (and so its height) changes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const go = () => {
      const r = card.getBoundingClientRect();
      const next = placePreview({ anchor: r, panel: { width: PREVIEW_WIDTH, height: el.offsetHeight }, viewport: { width: document.documentElement.clientWidth, height: window.innerHeight } });
      setPlace((p) => (p && p.left === next.left && p.top === next.top && p.side === next.side ? p : next));
    };
    go();
    const ro = new ResizeObserver(go);
    ro.observe(el);
    return () => ro.disconnect();
  }, [card, id]);

  // Opened with the keyboard: leave focus where it is (on the card); Tab from the card's title goes into the panel (see the host).
  const title = pub?.title ?? cardTitle;
  const toneColor = pub?.posterColor ?? tone ?? undefined;
  // A show's meta line comes ready-made from the server ("TV-MA · 2022–present · 2 seasons · Drama").
  const meta = pub ? (pub.meta ?? [pub.year, fmtRuntime(pub.runtime), pub.certification, pub.genres.slice(0, 2).join(", ")]).filter(Boolean).join(" · ") : "";
  const tagline = pub?.tagline && pub.tagline.length <= TAGLINE_MAX ? pub.tagline : null;
  const people = pub
    ? [
        pub.directors.length ? `Directed by ${pub.directors.join(", ")}` : null,
        pub.creators?.length ? `Created by ${pub.creators.join(", ")}` : null,
        pub.network ? `On ${pub.network}` : null,
        pub.cast.length ? `With ${pub.cast.join(", ")}` : null,
      ].filter(Boolean)
    : [];

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`Preview: ${title}`}
      data-preview-panel
      data-side={place?.side ?? "right"}
      data-via={via}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      // Keyboard focus inside holds it open (like the pointer); a button focused by a mouse click does not.
      onFocusCapture={(e) => e.target instanceof HTMLElement && e.target.matches(":focus-visible") && onEnter()}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !e.currentTarget.matches(":hover")) onLeave();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const f = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"));
        if (!f.length) return;
        // Tabbing past either end hands focus back to the card (the panel is not part of the page's tab order).
        if ((e.shiftKey && document.activeElement === f[0]) || (!e.shiftKey && document.activeElement === f[f.length - 1])) {
          e.preventDefault();
          onExit();
        }
      }}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden", "--tone": toneColor, width: PREVIEW_WIDTH } as React.CSSProperties}
      className="preview-in fixed z-[60] max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl border border-line-2 bg-pop text-fg shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]"
    >
      <div className="relative h-[150px] overflow-hidden rounded-t-2xl bg-s2">
        {pub?.backdropPath || pub?.posterPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={pub.backdropPath ? `${IMG}/w780${pub.backdropPath}` : `${IMG}/w342${pub.posterPath}`} alt="" decoding="async" className="size-full object-cover" />
        ) : (
          <div className="size-full" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--tone, #8f9bb3) 45%, #000), var(--s1))" }} />
        )}
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 via-50% to-transparent" />
        <h2 className="absolute inset-x-4 bottom-3 line-clamp-2 text-[19px] font-semibold leading-[1.15] tracking-[-0.01em] text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.45)]">
          <Link href={pub ? pageOf(pub) : `/${id < 0 ? "tv" : "movie"}/${Math.abs(id)}`} className="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-accent-hi">
            {title}
          </Link>
        </h2>
      </div>

      {pub === undefined ? (
        <Skeleton />
      ) : pub === null ? (
        <p className="px-4 pb-4 pt-3.5 text-[13.5px] text-fg-2">The preview isn’t available right now.</p>
      ) : (
        <div className="space-y-3 px-4 pb-3 pt-3.5">
          <div>
            {meta && <p className="text-[13px] text-fg-3">{meta}</p>}
            {pub.runLine && <p className="mt-1 text-[13px] font-medium text-fg-2">{pub.runLine}</p>}
            {tagline && <p className="mt-2 font-serif text-[17px] italic leading-snug text-fg-2">{tagline}</p>}
            {pub.overview && <p className={`${meta || tagline ? "mt-2" : ""} line-clamp-4 text-[13.5px] leading-[1.45] text-fg-2`}>{pub.overview}</p>}
            {people.length > 0 && (
              <p className="mt-2 text-[12.5px] leading-snug text-fg-3">
                {people.map((p, i) => (
                  <span key={i} className="block truncate">
                    {p}
                  </span>
                ))}
              </p>
            )}
          </div>
          <Scores pub={pub} me={me} />
          <Where pub={pub} me={me} />
          <You id={id} me={me} />
        </div>
      )}
      {pub && (
        <div className="px-4 pb-4">
          <Actions id={id} title={title} trailerKey={pub.trailerKey} onPin={onPin} />
        </div>
      )}
    </div>
  );
}
