"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { SECTIONS, type SectionData, type SectionItem, type SectionKey } from "@/lib/home-sections";
import { Switch } from "../account/switch";
import { ChevronLeft, ChevronRight, Close, Settings } from "../icons";
import { Poster } from "../poster";
import { ScrollFade } from "../scroll-fade";
import { ScoreIcon } from "../scores";
import { ServiceLogo } from "../service-logo";

/**
 * LAB ONLY (design lab "home sections", `?lab=sections-a|b|settings`): the two candidate layouts and the Settings mock, drawn with the
 * site's own tokens and parts. A = stacked compact rows (thumbnail chips), B = one "For you" carousel with tabs. Nothing is saved.
 */

const hrefOf = (it: SectionItem) => `/${it.media === "tv" ? "tv" : "movie"}/${it.id}`;

/** Prev / next for a sideways row (pointer devices only: touch swipes). */
function useRail() {
  const ref = useRef<HTMLUListElement>(null);
  const by = useCallback((dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  }, []);
  return { ref, by };
}

function RailArrows({ by }: { by: (d: 1 | -1) => void }) {
  const cls = "hit press grid size-8 place-items-center rounded-full bg-white/[0.07] text-fg-2 transition-colors hover:bg-white/[0.12] hover:text-fg";
  return (
    <div className="flex gap-1.5 max-[700px]:hidden">
      <button type="button" aria-label="Scroll left" onClick={() => by(-1)} className={cls}>
        <ChevronLeft className="size-4" />
      </button>
      <button type="button" aria-label="Scroll right" onClick={() => by(1)} className={cls}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

const FADE = "[mask-image:linear-gradient(to_right,transparent,#000_var(--fl,0px),#000_calc(100%-var(--fr,24px)),transparent)]";

function Score({ it }: { it: SectionItem }) {
  if (!it.score) return null;
  return (
    <span className="inline-flex items-center gap-1">
      <ScoreIcon spec={it.score} className={it.score.key === "imdb" ? "h-[10px] w-[20px]" : "size-[13px]"} />
      <b className="num text-[12px] font-semibold text-fg-2">{it.score.text}</b>
    </span>
  );
}

function Meta({ it, className = "" }: { it: SectionItem; className?: string }) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 text-[12px] leading-tight text-fg-3 ${className}`}>
      {it.logo && <ServiceLogo name={it.logo.name} logoPath={it.logo.path} className="size-4 rounded-[5px]" />}
      <span className="truncate">{it.meta}</span>
    </span>
  );
}

/* ───────────────────────── A: stacked compact rows ───────────────────────── */

function Chip({ it }: { it: SectionItem }) {
  return (
    <Link href={hrefOf(it)} className="press group/chip flex w-[208px] shrink-0 items-center gap-2.5 rounded-xl py-1 pr-2 outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-accent-hi min-[701px]:w-[252px] min-[701px]:gap-3 min-[701px]:py-1.5 min-[701px]:pr-3">
      {it.rank !== undefined && <span className="num -mr-1 w-4 shrink-0 text-right text-[19px] min-[701px]:w-5 min-[701px]:text-[22px] font-semibold leading-none text-fg-3">{it.rank}</span>}
      <span className="relative block h-[72px] w-12 shrink-0 overflow-hidden rounded-lg bg-s2 min-[701px]:h-[84px] min-[701px]:w-14">
        <Poster title={it.title} posterPath={it.posterPath} size="w185" />
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]" />
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 block text-[14px] font-semibold leading-[1.2] tracking-[-0.005em] group-hover/chip:text-white">{it.title}</span>
        <Meta it={it} className="mt-1.5" />
        <span className="mt-1 block">
          <Score it={it} />
        </span>
      </span>
    </Link>
  );
}

function RowA({ s, onHide }: { s: SectionData; onHide: () => void }) {
  const { ref, by } = useRail();
  const info = SECTIONS[s.key];
  return (
    <section aria-label={s.title ?? info.label} className="grid gap-x-6 gap-y-2.5 border-t border-line py-3 min-[701px]:grid-cols-[184px_minmax(0,1fr)] min-[701px]:gap-y-0 min-[701px]:py-4">
      <div className="wrap flex items-start justify-between gap-3 min-[701px]:!m-0 min-[701px]:!w-auto min-[701px]:flex-col min-[701px]:justify-start min-[701px]:gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-tight tracking-[-0.01em] min-[701px]:text-[16px]">{s.title ?? info.label}{s.note && <span className="ml-2 text-[12.5px] font-normal text-fg-3 min-[701px]:hidden">{s.note}</span>}</h2>
          {s.note && <p className="mt-0.5 text-[12.5px] text-fg-3 max-[700px]:hidden">{s.note}</p>}
        </div>
        <div className="flex items-center gap-3 min-[701px]:w-full min-[701px]:gap-2">
          <RailArrows by={by} />
          <button type="button" onClick={onHide} aria-label={`Hide ${s.title ?? info.label}`} className="hit press -mr-1 grid size-8 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/[0.07] hover:text-fg min-[701px]:mr-0 min-[701px]:w-auto min-[701px]:rounded-md min-[701px]:px-1.5 min-[701px]:text-[12.5px]">
            <Close className="size-4 min-[701px]:hidden" />
            <span className="max-[700px]:hidden">Hide</span>
          </button>
        </div>
      </div>
      <ul ref={ref} className={`rail-scroll no-scrollbar flex min-w-0 snap-x overflow-x-auto [--rail-gap:8px] ${FADE}`}>
        <ScrollFade />
        <li aria-hidden className="rail-gutter min-[701px]:hidden" />
        {s.items.map((it) => (
          <li key={it.key} className="snap-start">
            <Chip it={it} />
          </li>
        ))}
        <li aria-hidden className="rail-gutter min-[701px]:hidden" />
      </ul>
    </section>
  );
}

function HiddenLine({ label, onUndo }: { label: string; onUndo: () => void }) {
  return (
    <div className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-[13px] text-fg-3 min-[701px]:px-0">
      <span className="min-w-0 truncate">{label} hidden.</span>
      <button type="button" onClick={onUndo} className="btn btn-text !h-auto !min-h-0 !px-1 text-[13px]">
        Undo
      </button>
      <span aria-hidden>·</span>
      <Link href="/settings#home" className="underline-offset-4 hover:text-fg hover:underline">
        Home sections in Settings
      </Link>
    </div>
  );
}

export function SectionsA({ sections }: { sections: SectionData[] }) {
  const [hidden, setHidden] = useState<Set<SectionKey>>(new Set());
  const flip = (k: SectionKey, on: boolean) => setHidden((h) => { const n = new Set(h); if (on) n.add(k); else n.delete(k); return n; });
  return (
    <div className="mt-1 border-b border-line min-[701px]:mt-0">
      <div className="mx-auto w-full min-[701px]:w-[calc(100%-40px)] min-[901px]:w-[min(1376px,calc(100%-64px))]">
        {sections.map((s) =>
          hidden.has(s.key) ? <HiddenLine key={s.key} label={s.title ?? SECTIONS[s.key].label} onUndo={() => flip(s.key, false)} /> : <RowA key={s.key} s={s} onHide={() => flip(s.key, true)} />,
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── B: one "For you" carousel with tabs ───────────────────────── */

function Tile({ it }: { it: SectionItem }) {
  return (
    <Link href={hrefOf(it)} className="press group/tile block w-[27vw] min-w-[100px] shrink-0 snap-start outline-none min-[701px]:w-[140px] min-[1180px]:w-[152px]">
      <span className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-s2 transition-transform duration-300 group-hover/tile:-translate-y-0.5 group-focus-visible/tile:ring-2 group-focus-visible/tile:ring-accent-hi">
        <Poster title={it.title} posterPath={it.posterPath} size="w342" />
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />
        {it.rank !== undefined && <span className="num pointer-events-none absolute left-1.5 top-1.5 rounded-md border border-line-2 bg-bg/85 px-1.5 py-[3px] text-[11px] font-semibold leading-none">#{it.rank}</span>}
        {it.score && (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md border border-line-2 bg-bg/90 px-1.5 py-1">
            <Score it={it} />
          </span>
        )}
      </span>
      <span className="mt-2 block truncate text-[13px] font-semibold leading-tight">{it.title}</span>
      <Meta it={it} className="mt-1" />
    </Link>
  );
}

export function SectionsB({ sections }: { sections: SectionData[] }) {
  const [hidden, setHidden] = useState<Set<SectionKey>>(new Set());
  const [active, setActive] = useState<SectionKey>(sections[0]?.key ?? "trending");
  const { ref, by } = useRail();
  const shown = sections.filter((s) => !hidden.has(s.key));
  const cur = shown.find((s) => s.key === active) ?? shown[0];
  const gone = sections.filter((s) => hidden.has(s.key));
  const hideCur = () => {
    if (!cur) return;
    const i = shown.indexOf(cur);
    setHidden((h) => new Set(h).add(cur.key));
    setActive((shown[i + 1] ?? shown[i - 1] ?? cur).key);
  };
  const single = shown.length === 1;
  return (
    <div className="pb-1 pt-1 min-[701px]:pb-2">
      <div className="wrap flex items-center gap-2">
        {single && cur ? (
          <h2 className="min-w-0 flex-1 truncate text-[16px] font-semibold tracking-[-0.01em]">{cur.title ?? SECTIONS[cur.key].label}</h2>
        ) : (
          <div role="tablist" aria-label="For you" className="pill-row fade-x no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto">
            <ScrollFade />
            {shown.map((s) => {
              const on = s.key === cur?.key;
              return (
                <button
                  key={s.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActive(s.key)}
                  className={`hit press h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors max-[700px]:h-10 ${on ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
                >
                  {s.tab ?? SECTIONS[s.key].label}
                </button>
              );
            })}
          </div>
        )}
        {cur && (
          <div className="flex shrink-0 items-center gap-1.5">
            <RailArrows by={by} />
            <Link href="/settings#home" aria-label="Customize home sections" className="hit press grid size-8 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/[0.07] hover:text-fg max-[700px]:hidden">
              <Settings className="size-4" />
            </Link>
            <button type="button" onClick={hideCur} aria-label={`Hide ${cur.title ?? SECTIONS[cur.key].label}`} className="hit press grid size-8 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/[0.07] hover:text-fg">
              <Close className="size-4" />
            </button>
          </div>
        )}
      </div>
      {cur ? (
        <ul ref={ref} role="tabpanel" className={`rail-scroll no-scrollbar mt-3.5 flex snap-x overflow-x-auto pb-1 [--rail-gap:12px] min-[701px]:[--rail-gap:16px] ${FADE}`}>
          <ScrollFade />
          <li aria-hidden className="rail-gutter" />
          {cur.items.map((it) => (
            <li key={it.key} className="snap-start">
              <Tile it={it} />
            </li>
          ))}
          <li aria-hidden className="rail-gutter" />
        </ul>
      ) : (
        <div className="wrap flex items-center gap-2 py-2 text-[13px] text-fg-3">
          <span>All sections hidden.</span>
          <button type="button" onClick={() => setHidden(new Set())} className="btn btn-text !h-auto !min-h-0 !px-1 text-[13px]">
            Undo
          </button>
          <span aria-hidden>·</span>
          <Link href="/settings#home" className="underline-offset-4 hover:text-fg hover:underline">
            Home sections in Settings
          </Link>
        </div>
      )}
      {gone.length > 0 && cur && (
        <p className="wrap mt-1 text-[12.5px] text-fg-3">
          {gone.map((g) => g.tab ?? SECTIONS[g.key].label).join(", ")} hidden.{" "}
          <button type="button" onClick={() => setHidden(new Set())} className="underline underline-offset-4 hover:text-fg">
            Undo
          </button>
        </p>
      )}
    </div>
  );
}

/* ───────────────────────── Settings mock ───────────────────────── */

export function SectionsSettingsLab() {
  const [on, setOn] = useState<Record<SectionKey, boolean>>({ trending: true, popular: false, because: true, friends: true });
  const keys = Object.keys(SECTIONS) as SectionKey[];
  return (
    <div className="mx-auto w-full max-w-[1040px]">
      <h1 className="mb-6 mt-4 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:mt-6 min-[701px]:text-[30px]">Settings</h1>
      <p className="mb-2 text-[13px] text-fg-3">… Services, Languages, Review counts …</p>
      <section id="home" className="grid gap-x-12 gap-y-4 border-t border-line py-8 min-[901px]:grid-cols-[240px_minmax(0,1fr)]">
        <div>
          <h2 className="text-[18px] font-semibold leading-[1.2] tracking-[-0.01em]">Home sections</h2>
          <p className="mt-1.5 break-words text-[14px] leading-snug text-fg-3">Optional picks above the list on At home, In theaters and TV. Each switch saves as you flip it.</p>
        </div>
        <div className="min-w-0 max-w-[640px]">
          <ul className="divide-y divide-line border-y border-line">
            {keys.map((k) => (
              <li key={k} className="flex items-center gap-4 py-3">
                <label htmlFor={`sec-${k}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block text-[15px] font-medium leading-snug">{SECTIONS[k].label}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">{SECTIONS[k].hint}</span>
                </label>
                <Switch id={`sec-${k}`} on={on[k]} busy={false} label={SECTIONS[k].label} onChange={(v) => setOn((o) => ({ ...o, [k]: v }))} />
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] leading-snug text-fg-3">
            Rows follow the page you are on (movies or TV, at home or in theaters) and your services. They never include titles you marked <Link href="/library/not-interested" className="underline underline-offset-4 hover:text-fg">Not interested</Link>, and they are hidden while you filter the list or look at Coming soon.
          </p>
          <button type="button" onClick={() => setOn({ trending: true, popular: false, because: true, friends: true })} className="btn btn-text mt-3 !px-0 text-[13px]">
            Reset to defaults
          </button>
        </div>
      </section>
    </div>
  );
}
