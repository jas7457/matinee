"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { REFERENCE_COUNTRY } from "@/lib/countries";
import { DEFAULT_THRESHOLDS } from "@/lib/movie-filters";
import { friendsLine, previewMeta, type PreviewMe, type PreviewPublic } from "@/lib/preview";
import { placePreview, PREVIEW_WIDTH } from "@/lib/preview-position";
import { StarFilled } from "../icons";
import { ScoreIcon, scoreSpecs } from "../scores";
import { ShelfIcon } from "../shelf-menu";
import { useTitles } from "../titles-provider";
import { loadMe, loadPublic, PANEL_ID, peekMe, peekPublic } from "./data";

const IMG = "https://image.tmdb.org/t/p";

export type PanelProps = {
  id: number;
  card: HTMLElement;
  /** The card's own title (shown while loading). */
  cardTitle: string;
  tone: string | null;
  via: "pointer" | "keyboard";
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

/** One compact ratings line, like the poster strip: icon + number, no counts; dimmed below the viewer's review-count minimums. */
function Scores({ me }: { me: PreviewMe | null | undefined }) {
  const s = me?.scores; // comes with the viewer's part: a spoiler-free account never receives it
  const t = me?.thresholds ?? DEFAULT_THRESHOLDS;
  const specs = useMemo(() => (s ? scoreSpecs({ tomatometer: score(s.tomatometer, t.minCritics), popcornmeter: score(s.popcornmeter, t.minAudience), imdb: score(s.imdb, t.minVotes) }) : []), [s, t.minCritics, t.minAudience, t.minVotes]);
  if (!specs.length) return null;
  return (
    <ul aria-label="Ratings" className="flex items-center gap-x-3.5">
      {specs.map((sp) => (
        <li key={sp.key} aria-label={`${sp.name} ${sp.text}`} className={`flex items-center gap-1.5 ${sp.faded ? "opacity-55" : ""}`}>
          <ScoreIcon spec={sp} className={sp.key === "imdb" ? "h-[12px] w-[24px]" : "size-[15px]"} />
          <b className="num text-[13px] font-semibold leading-none tracking-[-0.01em]">{sp.text}</b>
        </li>
      ))}
    </ul>
  );
}

/** One small line: where the viewer has it ("On your Want to watch · You rated ★4.5") and what their friends did ("Sarah + 2 friends ★4.3"). Only when there is something to say. */
function You({ id, me }: { id: number; me: PreviewMe | null | undefined }) {
  const titles = useTitles();
  const cur = titles?.signedIn ? titles.get(id) : undefined;
  const friends = friendsLine(me?.friends ?? null);
  if (!cur && !friends) return null;
  const shelf = cur ? (cur.status === "want_to_watch" ? "On your Want to watch" : cur.status === "watching" ? "You’re watching this" : cur.status === "stopped" ? "You stopped watching this" : "You watched this") : null;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] leading-snug text-fg-2">
      {cur && <ShelfIcon status={cur.status} className="size-3.5 shrink-0" />}
      {shelf && <span>{shelf}</span>}
      {cur && cur.rating !== null && (
        <span className="inline-flex items-center gap-0.5 text-fg">
          · <StarFilled className="size-3" /> <b className="num font-semibold">{cur.rating / 4}</b>
        </span>
      )}
      {friends && <span className="text-fg-3">{cur ? "· " : ""}{friends}</span>}
    </p>
  );
}

function Skeleton() {
  return (
    <div aria-hidden className="space-y-2.5 px-3.5 pb-3.5 pt-3">
      <div className="skeleton h-3 w-2/3 rounded" />
      <div className="space-y-2">
        <div className="skeleton h-3 w-full rounded" />
        <div className="skeleton h-3 w-full rounded" />
        <div className="skeleton h-3 w-4/5 rounded" />
      </div>
    </div>
  );
}

export function PreviewPanel({ id, card, cardTitle, tone, via }: PanelProps) {
  const { pub, me } = usePreviewData(id);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; side: "right" | "left" } | null>(null);

  // Place it beside the card; re-place when its content (and so its height) changes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const go = () => {
      const r = card.getBoundingClientRect();
      // The header is pinned: the panel never covers its row (the filter bar under it is fine, as before).
      const headerBottom = document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
      const next = placePreview({ anchor: r, panel: { width: PREVIEW_WIDTH, height: el.offsetHeight }, viewport: { width: document.documentElement.clientWidth, height: window.innerHeight }, minTop: Math.max(12, Math.round(headerBottom) + 12) });
      setPlace((p) => (p && p.left === next.left && p.top === next.top && p.side === next.side ? p : next));
    };
    go();
    const ro = new ResizeObserver(go);
    ro.observe(el);
    return () => ro.disconnect();
  }, [card, id]);

  const title = pub?.title ?? cardTitle;
  const toneColor = pub?.posterColor ?? tone ?? undefined;
  const meta = pub ? previewMeta(pub, me?.country ?? REFERENCE_COUNTRY).join(" · ") : "";

  return (
    <div
      ref={box}
      id={PANEL_ID}
      role="tooltip"
      data-preview-panel
      data-side={place?.side ?? "right"}
      data-via={via}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden", "--tone": toneColor, width: PREVIEW_WIDTH } as React.CSSProperties}
      // A peek, not a menu: the pointer passes straight through it (to the card, or to a neighbour it happens to cover).
      className="preview-in pointer-events-none fixed z-[60] max-h-[calc(100vh-var(--stick-top)-24px)] overflow-hidden rounded-2xl border border-line-2 bg-pop text-fg shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]"
    >
      <div className="relative h-[84px] overflow-hidden bg-s2">
        {pub?.backdropPath || pub?.posterPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={pub.backdropPath ? `${IMG}/w780${pub.backdropPath}` : `${IMG}/w342${pub.posterPath}`} alt="" decoding="async" className="size-full object-cover" />
        ) : (
          <div className="size-full" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--tone, #8f9bb3) 45%, #000), var(--s1))" }} />
        )}
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 via-55% to-transparent" />
        <h2 className="absolute inset-x-3.5 bottom-2.5 line-clamp-2 text-[17px] font-semibold leading-[1.15] tracking-[-0.01em] text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.45)]">{title}</h2>
      </div>

      {pub === undefined ? (
        <Skeleton />
      ) : pub === null ? (
        <p className="px-3.5 pb-3.5 pt-3 text-[13px] text-fg-2">The preview isn’t available right now.</p>
      ) : (
        <div className="space-y-2.5 px-3.5 pb-3.5 pt-3">
          <div className="space-y-1.5">
            {meta && <p className="text-[12.5px] leading-snug text-fg-3">{meta}</p>}
            {pub.overview && <p className="line-clamp-4 text-[13px] leading-[1.45] text-fg-2">{pub.overview}</p>}
          </div>
          <Scores me={me} />
          <You id={id} me={me} />
        </div>
      )}
    </div>
  );
}
